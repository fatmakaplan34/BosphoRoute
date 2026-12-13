from collections import Counter
from datetime import datetime, timedelta
from typing import Optional, Literal
from fastapi import FastAPI, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel
from db import db_cursor
import simulation

app = FastAPI(title="BosphoRoute — Live Client & Endpoint API (CED)")

simulation.install(app)

PERIOD_HOURS = {
    "AM_PEAK": (6, 10),
    "MIDDAY": (10, 16),
    "PM_PEAK": (16, 20),
    "NIGHT": (20, 24),
}

# Otobüs güncelleme isteği için veri doğrulama şeması 
BusStatus = Literal["Active", "Maintenance", "Inactive", "Unknown"]


class BusUpdateSchema(BaseModel): 
  capacity: Optional[int] = None 
  bus_type: Optional[str] = None 
  status: Optional[BusStatus] = None

# --- Pydantic Modelleri (01_schema_ddl (1).sql ile Uyumlu) ---
class RouteCreate(BaseModel):
    route_number: str
    route_name: str
    start_point: str
    end_point: str
    status: str = "Active"
    min_trips_per_hour: int = 2


class RoutePatch(BaseModel):
    route_name: Optional[str] = None
    start_point: Optional[str] = None
    end_point: Optional[str] = None
    status: Optional[str] = None
    min_trips_per_hour: Optional[int] = None


class BusCreate(BaseModel):
    registration_number: str
    capacity: int
    bus_type: str = "Solo"
    status: BusStatus = "Active"


class BusPatch(BaseModel):
    capacity: Optional[int] = None
    bus_type: Optional[str] = None
    status: Optional[BusStatus] = None


class TripCreate(BaseModel):
    route_id: int
    bus_id: int
    departure_time: str
    arrival_time: str
    trip_status: str = "Scheduled"


class PassengerCountCreate(BaseModel):
    trip_id: int
    route_stop_id: int
    boarding_count: int
    alighting_count: int
    recorded_at: str


class DemandSnapshotCreate(BaseModel):
    route_id: int
    analysis_date: str
    time_period: str


AllocationStatus = Literal["Proposed", "Approved", "Active", "Completed", "Cancelled", "Unknown"]


class AllocationCreate(BaseModel):
    bus_id: int
    source_route_id: int
    destination_route_id: int
    effective_from: datetime
    effective_until: Optional[datetime] = None
    allocation_status: AllocationStatus = "Proposed"
    reason: Optional[str] = None


class AllocationEndPatch(BaseModel):
    effective_until: Optional[datetime] = None
    allocation_status: Optional[AllocationStatus] = None


# --- Ana Sayfa & Canli Operasyon Paneli (/ui) ---
@app.get("/")
def root():
    return RedirectResponse(url="/ui")


# --- 1. Route & Stop Explorer ---
@app.get("/routes")
def get_routes():
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM BusRoutes ORDER BY route_id DESC")
        return cur.fetchall()


def road_geometry(route, stops):
    """Match an IETT shape to the database route and its ordered stops."""
    shapes = Path(__file__).with_name("shapes")
    file = next((path for path in shapes.glob("*.wkt")
                 if path.stem.split("_")[0] == route["route_number"]), None)
    if not file:
        return None
    wkt = file.read_text().strip()
    parts = wkt.removeprefix("MULTILINESTRING (").removesuffix(")").split(",\n")
    if len(parts) != len(stops) - 1:
        return None
    segments = []
    for i, part in enumerate(parts):
        coords = [list(map(float, pair.split())) for pair in part.strip("()").split(",")]
        # Reject other directions and edited stop sequences. IETT road
        # endpoints can be offset from stop poles by several metres.
        for (lon, lat), stop in zip((coords[0], coords[-1]), stops[i:i+2]):
            if stop["latitude"] is None or stop["longitude"] is None:
                return None
            if abs(lat - float(stop["latitude"])) > .00065 or abs(lon - float(stop["longitude"])) > .00065:
                return None
        segments.append(coords)
    return {"type": "MultiLineString", "coordinates": segments, "source": "İETT " + file.stem}


@app.get("/routes/{route_id}/stop-flow")
def get_route_stop_flow(route_id: int, bus_id: Optional[int] = Query(default=None),
                        trip_id: Optional[int] = Query(default=None)):
    with db_cursor() as (_, cur):
        cur.execute("SELECT route_id, route_number, route_name FROM BusRoutes WHERE route_id = %s", (route_id,))
        route = cur.fetchone()
        if not route:
            raise HTTPException(status_code=404, detail="Hat bulunamadi.")

        cur.execute(
            """
            SELECT
                rs.route_stop_id,
                rs.stop_order,
                bs.stop_name,
                bs.location_description,
                bs.latitude,
                bs.longitude,
                COALESCE(SUM(pc.boarding_count), 0) AS total_boardings,
                COALESCE(SUM(pc.alighting_count), 0) AS total_alightings,
                COALESCE(SUM(pc.boarding_count - pc.alighting_count), 0) AS net_stop_change,
                MAX(pc.recorded_at) AS last_recorded_at
            FROM RouteStops rs
            JOIN BusStops bs ON bs.stop_id = rs.stop_id
            LEFT JOIN PassengerCounts pc ON pc.route_stop_id = rs.route_stop_id
            WHERE rs.route_id = %s
            GROUP BY
                rs.route_stop_id,
                rs.stop_order,
                bs.stop_name,
                bs.location_description,
                bs.latitude,
                bs.longitude
            ORDER BY rs.stop_order ASC
            """,
            (route_id,),
        )
        stops = cur.fetchall()
        cur.execute("""
            SELECT SUM(p.boarding_count) AS boardings, SUM(p.alighting_count) AS alightings
            FROM Trips t JOIN PassengerCounts p ON p.trip_id=t.trip_id
            WHERE t.route_id=%s AND t.trip_status='Completed'
        """,(route_id,))
        completed = cur.fetchone()

        # Route totals above include all trips. Only a measured stop on the
        # selected trip can have a trip load, including a measured zero.
        selected_bus_info = None
        counts = {}
        if trip_id is not None or bus_id is not None:
            cur.execute("""
                SELECT t.trip_id, b.bus_id, b.registration_number, b.capacity,
                       b.bus_type, b.status
                FROM Trips t JOIN Buses b ON t.bus_id = b.bus_id
                WHERE t.route_id = %s AND (%s IS NULL OR t.trip_id = %s)
                  AND (%s IS NULL OR t.bus_id = %s)
                ORDER BY (t.trip_status = 'In Progress') DESC,
                         EXISTS (SELECT 1 FROM PassengerCounts c WHERE c.trip_id=t.trip_id) DESC,
                         t.departure_time DESC, t.trip_id DESC LIMIT 1
            """, (route_id, trip_id, trip_id, bus_id, bus_id))
            selected_bus_info = cur.fetchone()
            if not selected_bus_info and trip_id is not None:
                raise HTTPException(404, "Sefer bu hat veya otobüsle eşleşmiyor.")
        if selected_bus_info:
            cur.execute("""
                SELECT stop_order, boarding_count, alighting_count,
                       passengers_on_board, occupancy_percentage
                FROM vw_trip_occupancy WHERE trip_id = %s AND route_id = %s
                ORDER BY stop_order
            """, (selected_bus_info["trip_id"], route_id))
            counts = {row["stop_order"]: row for row in cur.fetchall()}
            last = next((s for s in reversed(stops) if s["stop_order"] in counts), {})
            current = counts.get(last.get("stop_order"), {})
            selected_bus_info.update(
                current_passengers=current.get("passengers_on_board"),
                occupancy_percentage=current.get("occupancy_percentage"),
                latitude=last.get("latitude"), longitude=last.get("longitude"),
                location_label=last.get("stop_name"),
                location_source="Son sayım durağı" if last else "Sayım yok",
            )
        for stop in stops:
            count = counts.get(stop["stop_order"], {})
            stop.update(trip_boardings=count.get("boarding_count"),
                        trip_alightings=count.get("alighting_count"),
                        cumulative_passenger_load=count.get("passengers_on_board"))

    return {"completed": completed, "route": route, "stops_flow": stops, "selected_bus": selected_bus_info, "geometry": road_geometry(route, stops)}


@app.post("/routes", status_code=201)
def create_route(payload: RouteCreate):
    with db_cursor() as (_, cur):
        cur.execute(
            """
            INSERT INTO BusRoutes
                (route_number, route_name, start_point, end_point, status, min_trips_per_hour)
            VALUES (%s, %s, %s, %s, %s, %s)
            """,
            (
                payload.route_number,
                payload.route_name,
                payload.start_point,
                payload.end_point,
                payload.status,
                payload.min_trips_per_hour,
            ),
        )
        return {"message": "Hat olusturuldu", "route_id": cur.lastrowid}


@app.patch("/routes/{route_id}")
def patch_route(route_id: int, payload: RoutePatch):
    updates, params = [], []
    for field, val in [
        ("route_name", payload.route_name),
        ("start_point", payload.start_point),
        ("end_point", payload.end_point),
        ("status", payload.status),
        ("min_trips_per_hour", payload.min_trips_per_hour),
    ]:
        if val is not None:
            updates.append(f"{field} = %s")
            params.append(val)
    if not updates:
        raise HTTPException(status_code=400, detail="Guncellenecek alan girilmedi.")
    params.append(route_id)
    with db_cursor() as (_, cur):
        cur.execute(f"UPDATE BusRoutes SET {', '.join(updates)} WHERE route_id = %s", tuple(params))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Hat bulunamadi.")
    return {"message": "Hat guncellendi", "route_id": route_id}


@app.delete("/routes/{route_id}")
def delete_route(route_id: int):
    with db_cursor() as (_, cur):
        cur.execute("SELECT status FROM BusRoutes WHERE route_id = %s", (route_id,))
        row = cur.fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Hat bulunamadi.")
        if row.get("status") == "Active":
            raise HTTPException(
                status_code=409,
                detail="Aktif hat silinemez (Justified Gap). Once durumu 'Inactive' yapin.",
            )
        cur.execute("DELETE FROM BusRoutes WHERE route_id = %s", (route_id,))
    return {"message": "Pasif ve iliskisiz hat silindi", "route_id": route_id}


# --- 2. Fleet & Vehicle Management ---
@app.get("/buses")
def get_buses():
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM Buses ORDER BY bus_id DESC")
        return cur.fetchall()


@app.post("/buses", status_code=201)
def create_bus(payload: BusCreate):
    with db_cursor() as (_, cur):
        cur.execute(
            """
            INSERT INTO Buses (registration_number, capacity, bus_type, status)
            VALUES (%s, %s, %s, %s)
            """,
            (payload.registration_number, payload.capacity, payload.bus_type, payload.status),
        )
        return {"message": "Otobus eklendi", "bus_id": cur.lastrowid}


@app.patch("/buses/{bus_id}")
def update_bus(bus_id: int, bus_data: BusUpdateSchema):
    updates = []
    params = []
    
    if bus_data.capacity is not None:
        if bus_data.capacity <= 0:
            raise HTTPException(status_code=400, detail="Kapasite 0'dan büyük olmalıdır.")
        updates.append("capacity = %s")
        params.append(bus_data.capacity)
        
    if bus_data.bus_type is not None:
        updates.append("bus_type = %s")
        params.append(bus_data.bus_type)
        
    if bus_data.status is not None:
        updates.append("status = %s")
        params.append(bus_data.status)
        
    if not updates:
        raise HTTPException(status_code=400, detail="Güncellenecek en az bir alan gönderilmelidir.")
        
    params.append(bus_id)
    query = f"UPDATE Buses SET {', '.join(updates)} WHERE bus_id = %s"
    
    with db_cursor() as (_, cur):
        cur.execute(query, tuple(params))
        affected = cur.rowcount
        cur.execute("""SELECT s.trip_id FROM SimulationTrips s JOIN Trips t USING(trip_id)
                       WHERE t.bus_id=%s LIMIT 1 FOR UPDATE""", (bus_id,))
        if cur.fetchone():
            raise HTTPException(409, "Simülasyona bağlı araç değiştirilemez. Önce simülasyonu sıfırlayın.")
        if affected == 0:
            cur.execute("SELECT bus_id FROM Buses WHERE bus_id = %s", (bus_id,))
            if cur.fetchone() is None:
                raise HTTPException(status_code=404, detail=f"ID {bus_id} olan otobüs bulunamadı.")
    return {"message": f"Otobüs #{bus_id} başarıyla güncellendi.", "status": bus_data.status}


@app.delete("/buses/{bus_id}")
def delete_bus_blocked(bus_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"Otobus #{bus_id} Justified Gap geregi silinemez; durumunu 'Inactive' yapin.",
    )


# --- 3. Trip Scheduling (sp_schedule_trip) ---
@app.get("/trips")
def get_trips():
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM Trips ORDER BY departure_time DESC, trip_id DESC")
        return cur.fetchall()


@app.post("/trips", status_code=201)
def create_trip(payload: TripCreate):
    with db_cursor() as (_, cur):
        cur.callproc(
            "sp_schedule_trip",
            (
                payload.route_id,
                payload.bus_id,
                payload.departure_time,
                payload.arrival_time,
                payload.trip_status,
            ),
        )
        cur.execute("SELECT LAST_INSERT_ID() AS trip_id")
        row = cur.fetchone() or {}
        return {"message": "Sefer sp_schedule_trip ile planlandi", "trip_id": row.get("trip_id")}


@app.delete("/trips/{trip_id}")
def delete_trip_blocked(trip_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"Sefer #{trip_id} Justified Gap geregi silinemez (sefer gecmisi korunur).",
    )


# --- 4. Akbil Binis/Inis & Dakika Bazli Canli Yogunluk ---
@app.post("/passenger-counts", status_code=201)
def create_passenger_count(payload: PassengerCountCreate):
    with db_cursor() as (_, cur):
        cur.execute("SELECT trip_id FROM SimulationTrips WHERE trip_id=%s", (payload.trip_id,))
        if cur.fetchone():
            raise HTTPException(409, "Bu seferin sayımları simülasyon tarafından kaydediliyor.")
        cur.callproc(
            "sp_record_passenger_count",
            (
                payload.trip_id,
                payload.route_stop_id,
                payload.boarding_count,
                payload.alighting_count,
                payload.recorded_at,
            ),
        )
        cur.execute("SELECT LAST_INSERT_ID() AS count_id")
        row = cur.fetchone() or {}
        return {"message": "Akbil binis/inis kaydi alindi", "count_id": row.get("count_id")}

@app.get("/trips/{trip_id}/live-occupancy")
def get_trip_live_occupancy(trip_id: int, window_minutes: int = Query(default=5, ge=1, le=240)):
    with db_cursor() as (_, cur):
        cur.execute(
            """
            SELECT
                t.trip_id,
                t.route_id,
                t.bus_id,
                t.trip_status,
                b.registration_number,
                b.capacity,
                COALESCE(SUM(pc.boarding_count), 0) AS total_boardings,
                COALESCE(SUM(pc.alighting_count), 0) AS total_alightings,
                COALESCE(SUM(pc.boarding_count - pc.alighting_count), 0) AS current_passengers,
                MAX(pc.recorded_at) AS latest_event_at, MAX(rs.stop_order) AS last_order
            FROM Trips t
            JOIN Buses b ON b.bus_id = t.bus_id
            LEFT JOIN PassengerCounts pc ON pc.trip_id = t.trip_id
            LEFT JOIN RouteStops rs ON rs.route_stop_id = pc.route_stop_id
            WHERE t.trip_id = %s
            GROUP BY t.trip_id, t.route_id, t.bus_id, t.trip_status, b.registration_number, b.capacity
            """,
            (trip_id,),
        )
        trip_row = cur.fetchone()
        if not trip_row:
            raise HTTPException(status_code=404, detail="Sefer bulunamadi.")

        ref_time = trip_row["latest_event_at"]
        recent_boardings = 0
        recent_alightings = 0
        recent_net_change = 0

        if ref_time is not None:
            cur.execute(
                """
                SELECT
                    COALESCE(SUM(boarding_count), 0) AS win_boardings,
                    COALESCE(SUM(alighting_count), 0) AS win_alightings,
                    COALESCE(SUM(boarding_count - alighting_count), 0) AS win_net
                FROM PassengerCounts
                WHERE trip_id = %s
                  AND recorded_at >= DATE_SUB(%s, INTERVAL %s MINUTE)
                  AND recorded_at <= %s
                """,
                (trip_id, ref_time, window_minutes, ref_time),
            )
            win_row = cur.fetchone() or {}
            recent_boardings = int(win_row.get("win_boardings") or 0)
            recent_alightings = int(win_row.get("win_alightings") or 0)
            recent_net_change = int(win_row.get("win_net") or 0)

    capacity = int(trip_row["capacity"] or 1)
    current_pax = int(trip_row["current_passengers"] or 0)
    occupancy_pct = round((current_pax / capacity) * 100, 2)

    return {
        "trip_id": trip_row["trip_id"],
        "bus_registration": trip_row["registration_number"],
        "bus_capacity": capacity,
        "current_passengers": current_pax,
        "occupancy_percentage": occupancy_pct,
        "total_boardings": int(trip_row["total_boardings"] or 0),
        "total_alightings": int(trip_row["total_alightings"] or 0),
        "window_minutes": window_minutes,
        "last_stop_order": trip_row["last_order"],
        "window_reference_time": str(ref_time) if ref_time else None,
        "window_boardings": recent_boardings,
        "window_alightings": recent_alightings,
        "window_net_change": recent_net_change,
    }


@app.delete("/passenger-counts/{count_id}")
def delete_passenger_count_blocked(count_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"Sayim #{count_id} Justified Gap geregi silinemez (denetim izi korunur).",
    )


# --- 5. Demand & Analytics Dashboard (Views + Otomatik RouteDemand Snapshot) ---
@app.get("/demand")
def get_demand():
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM RouteDemand ORDER BY analysis_date DESC, demand_id DESC")
        return cur.fetchall()


@app.post("/demand/snapshot", status_code=201)
def create_demand_snapshot(payload: DemandSnapshotCreate):
    if payload.time_period not in PERIOD_HOURS:
        raise HTTPException(
            status_code=400,
            detail="Gecersiz time_period. AM_PEAK, MIDDAY, PM_PEAK veya NIGHT secin.",
        )
    start_h, end_h = PERIOD_HOURS[payload.time_period]

    with db_cursor() as (_, cur):
        cur.execute("SELECT route_id, route_number FROM BusRoutes WHERE route_id = %s", (payload.route_id,))
        route = cur.fetchone()
        if not route:
            raise HTTPException(status_code=404, detail="Hat bulunamadi.")

        cur.execute(
            """
            SELECT
                COALESCE(SUM(t_stats.trip_boardings), 0) AS total_demand,
                ROUND(AVG(t_stats.trip_occupancy_pct), 2) AS avg_occupancy
            FROM (
                SELECT
                    t.trip_id,
                    SUM(v.boarding_count) AS trip_boardings,
                    AVG(v.occupancy_percentage) AS trip_occupancy_pct
                FROM Trips t
                JOIN vw_trip_occupancy v ON v.trip_id = t.trip_id
                WHERE t.route_id = %s
                  AND DATE(t.departure_time) = %s
                  AND HOUR(t.departure_time) >= %s
                  AND HOUR(t.departure_time) < %s
                GROUP BY t.trip_id
            ) AS t_stats
            """,
            (payload.route_id, payload.analysis_date, start_h, end_h),
        )
        calc = cur.fetchone()
        passenger_demand = int(calc["total_demand"] or 0)
        average_occupancy = (
            float(calc["avg_occupancy"]) if calc["avg_occupancy"] is not None else None
        )

        cur.execute(
            """
            INSERT INTO RouteDemand
                (route_id, analysis_date, time_period, passenger_demand, average_occupancy)
            VALUES (%s, %s, %s, %s, %s)
            """,
            (
                payload.route_id,
                payload.analysis_date,
                payload.time_period,
                passenger_demand,
                average_occupancy,
            ),
        )
        demand_id = cur.lastrowid

    if average_occupancy is None:
        classification = "UNKNOWN (no passenger counts)"
    elif average_occupancy < 30:
        classification = "LOW (<30% - BR-09)"
    elif average_occupancy > 80:
        classification = "HIGH (>80% - BR-10)"
    else:
        classification = "NORMAL (30%-80%)"
    return {
        "message": "Doluluk ve talep sistem tarafindan hesaplanip snapshot olusturuldu",
        "demand_id": demand_id,
        "computed": {
            "route_id": payload.route_id,
            "analysis_date": payload.analysis_date,
            "time_period": payload.time_period,
            "passenger_demand": passenger_demand,
            "average_occupancy": average_occupancy,
            "classification": classification,
        },
    }


@app.patch("/demand/{demand_id}")
def patch_demand_blocked(demand_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"RouteDemand #{demand_id} degismez donem snapshot'idir; guncellenemez (Justified Gap).",
    )


@app.delete("/demand/{demand_id}")
def delete_demand_blocked(demand_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"RouteDemand #{demand_id} degismez donem snapshot'idir; silinemez (Justified Gap).",
    )


@app.get("/dashboard")
def get_dashboard():
    with db_cursor() as (_, cur):
        cur.execute("SELECT COUNT(*) AS cnt FROM BusRoutes")
        routes_cnt = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM Buses")
        buses_cnt = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM Trips")
        trips_cnt = cur.fetchone()["cnt"]

        cur.execute("SELECT COUNT(*) AS cnt FROM RouteDemand")
        snapshots_cnt = cur.fetchone()["cnt"]

        cur.execute("SELECT * FROM vw_route_demand_summary LIMIT 20")
        demand_summary = cur.fetchall()

        cur.execute("SELECT * FROM vw_bus_utilization LIMIT 20")
        bus_utilization = cur.fetchall()

        cur.execute("SELECT * FROM vw_route_service_status LIMIT 20")
        service_status = cur.fetchall()

        cur.execute("SELECT * FROM vw_trip_occupancy LIMIT 20")
        trip_occupancy = cur.fetchall()

    return {
        "kpis": {
            "total_routes": routes_cnt,
            "total_buses": buses_cnt,
            "total_trips": trips_cnt,
            "demand_snapshots": snapshots_cnt,
        },
        "views": {
            "vw_route_demand_summary": demand_summary,
            "vw_bus_utilization": bus_utilization,
            "vw_route_service_status": service_status,
            "vw_trip_occupancy": trip_occupancy,
        },
    }


# --- 6. Reallocation Console ---
@app.get("/allocations")
def get_allocations():
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM BusAllocations ORDER BY allocation_id DESC")
        return cur.fetchall()


ELIGIBLE_TRIPS = ("Scheduled", "In Progress", "Completed")


def validate_allocation_approval(cur, allocation, *, exclude_id=None):
    """Validate a reservation against the current schedule under route and bus locks."""
    bus = allocation["bus_id"]
    source = allocation["source_route_id"]
    destination = allocation["destination_route_id"]
    start = allocation["effective_from"]
    end = allocation["effective_until"]
    if source == destination or end is None or end <= start:
        raise HTTPException(422, "Onay için farklı hatlar ve geçerli bir bitiş zamanı gerekli.")

    cur.execute("SELECT status FROM Buses WHERE bus_id=%s FOR UPDATE", (bus,))
    bus_row = cur.fetchone()
    if not bus_row or bus_row["status"] != "Active":
        raise HTTPException(409, "Aktarım için aktif otobüs gerekli.")

    cur.execute("""
        SELECT route_id, status, min_trips_per_hour FROM BusRoutes
        WHERE route_id IN (%s,%s) ORDER BY route_id FOR UPDATE
    """, tuple(sorted((source, destination))))
    routes = {r["route_id"]: r for r in cur.fetchall()}
    if len(routes) != 2 or any(r["status"] != "Active" for r in routes.values()):
        raise HTTPException(409, "Kaynak ve hedef hat aktif olmalı.")

    cur.execute("""
        SELECT bus_id, source_route_id, destination_route_id, effective_from, effective_until
        FROM BusAllocations
        WHERE allocation_status IN ('Approved','Active')
          AND allocation_id <> %s AND effective_from < %s
          AND (effective_until IS NULL OR effective_until > %s)
    """, (exclude_id or 0, end, start))
    reservations = cur.fetchall()
    if any(r["bus_id"] == bus for r in reservations):
        raise HTTPException(409, "Otobüsün bu zaman aralığında çakışan bir tahsisi var.")

    hour = start.replace(minute=0, second=0, microsecond=0)
    last = (end - timedelta(microseconds=1)).replace(minute=0, second=0, microsecond=0)
    cur.execute("""
        SELECT route_id, bus_id, departure_time, arrival_time FROM Trips
        WHERE route_id IN (%s,%s) AND departure_time >= %s AND departure_time < %s
          AND trip_status IN (%s,%s,%s)
        FOR UPDATE
    """, (source, destination, hour, last + timedelta(hours=1), *ELIGIBLE_TRIPS))
    trips = cur.fetchall()

    def overlaps(trip, begin, finish):
        return trip["arrival_time"] > begin and (finish is None or trip["departure_time"] < finish)

    retained = Counter()
    removed = set()
    for trip in trips:
        if trip["route_id"] != source:
            continue
        slot = trip["departure_time"].replace(minute=0, second=0, microsecond=0)
        if trip["bus_id"] == bus and overlaps(trip, start, end):
            removed.add(slot)
            continue
        if not any(r["source_route_id"] == source and r["bus_id"] == trip["bus_id"]
                   and overlaps(trip, r["effective_from"], r["effective_until"]) for r in reservations):
            retained[slot] += 1

    if not removed:
        raise HTTPException(409, "Bu aralıkta otobüsün kaynak hatta aktarılabilir seferi yok.")
    minimum = routes[source]["min_trips_per_hour"]
    for slot in sorted(removed):
        if retained[slot] < minimum:
            raise HTTPException(409, f"BR-11: {slot:%H:%M} kaynak hat aktarım sonrası "
                                     f"{retained[slot]} seferle minimum {minimum} seferin altında kalır.")

    period = next((name for name, (a, b) in PERIOD_HOURS.items() if a <= start.hour < b), "")
    cur.execute("""
        SELECT route_id, average_occupancy FROM RouteDemand
        WHERE route_id IN (%s,%s) AND analysis_date <= %s AND time_period IN (%s,%s)
        ORDER BY analysis_date DESC, (time_period = %s) DESC, demand_id DESC
    """, (source, destination, start.date(), start.strftime("%H:00"), period, start.strftime("%H:00")))
    demand = {}
    for row in cur.fetchall():
        demand.setdefault(row["route_id"], row["average_occupancy"])
    if demand.get(source) is None or demand.get(destination) is None:
        raise HTTPException(409, "Her iki hat için karşılaştırılabilir doluluk kaydı gerekli.")
    if demand[source] >= 30 or demand[destination] <= 80:
        raise HTTPException(409, "Aktarım için kaynak doluluğu <%30 ve hedef doluluğu >%80 olmalı.")

    first_hour_end = hour + timedelta(hours=1)
    destination_service = sum(t["route_id"] == destination and t["departure_time"] < first_hour_end for t in trips)
    reserved_inbound = sum(
        r["destination_route_id"] == destination and r["effective_from"] < first_hour_end
        and (r["effective_until"] is None or r["effective_until"] > start) for r in reservations
    )
    if destination_service + reserved_inbound >= routes[destination]["min_trips_per_hour"]:
        raise HTTPException(409, "Hedef hatta başlangıç saatinde ek hizmet açığı bulunamadı.")


@app.post("/allocations", status_code=201)
def create_allocation(payload: AllocationCreate):
    if payload.allocation_status not in ("Proposed", "Approved", "Active"):
        raise HTTPException(422, "Yeni tahsis Proposed, Approved veya Active olmalı.")
    if payload.effective_from.tzinfo or (payload.effective_until and payload.effective_until.tzinfo):
        raise HTTPException(422, "Saatleri İstanbul yerel saati olarak saat dilimi eki olmadan girin.")
    with db_cursor() as (_, cur):
        if payload.allocation_status in ("Approved", "Active"):
            validate_allocation_approval(cur, payload.model_dump())
        cur.execute(
            """
            INSERT INTO BusAllocations
                (bus_id, source_route_id, destination_route_id, effective_from, effective_until, allocation_status, reason)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (
                payload.bus_id,
                payload.source_route_id,
                payload.destination_route_id,
                payload.effective_from,
                payload.effective_until,
                payload.allocation_status,
                payload.reason,
            ),
        )
        return {"message": "Otobus aktarimi kaydedildi", "allocation_id": cur.lastrowid}


@app.patch("/allocations/{allocation_id}")
def patch_allocation_end(allocation_id: int, payload: AllocationEndPatch):
    updates, params = [], []
    if payload.effective_until is not None:
        updates.append("effective_until = %s")
        params.append(payload.effective_until)
    if payload.allocation_status is not None:
        updates.append("allocation_status = %s")
        params.append(payload.allocation_status)
    if not updates:
        raise HTTPException(status_code=400, detail="Guncellenecek alan girilmedi.")
    params.append(allocation_id)
    with db_cursor() as (_, cur):
        cur.execute("SELECT * FROM BusAllocations WHERE allocation_id=%s FOR UPDATE", (allocation_id,))
        current = cur.fetchone()
        if current is None:
            raise HTTPException(404, "Aktarim kaydi bulunamadi.")
        if payload.effective_until and payload.effective_until.tzinfo:
            raise HTTPException(422, "Bitiş zamanını İstanbul yerel saati olarak girin.")
        updated = {**current, **payload.model_dump(exclude_none=True)}
        status = updated["allocation_status"]
        transitions = {
            "Proposed": {"Approved", "Cancelled"},
            "Approved": {"Active", "Cancelled"},
            "Active": {"Completed", "Cancelled"},
        }
        previous = current["allocation_status"]
        if status != previous and status not in transitions.get(previous, set()):
            raise HTTPException(409, "Geçersiz tahsis durum geçişi.")
        if status in ("Approved", "Active") and (
            previous not in ("Approved", "Active") or payload.effective_until is not None
        ):
            validate_allocation_approval(cur, updated, exclude_id=allocation_id)
        cur.execute(f"UPDATE BusAllocations SET {', '.join(updates)} WHERE allocation_id = %s", tuple(params))
    return {"message": "Aktarim kaydi guncellendi", "allocation_id": allocation_id}


@app.delete("/allocations/{allocation_id}")
def delete_allocation_blocked(allocation_id: int):
    raise HTTPException(
        status_code=409,
        detail=f"Aktarim #{allocation_id} Justified Gap geregi silinemez (aktarim gecmisi korunur).",
    )

from pathlib import Path
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

assets = Path(__file__).resolve().parent / "static"
app.mount("/panel-assets", StaticFiles(directory=assets), name="panel-assets")

@app.get("/ui", include_in_schema=False)
def operations_panel():
    return FileResponse(assets / "index.html")

@app.get("/measurements")
def measurements():
    """Latest measured trip per bus and all-time peak per route."""
    with db_cursor() as (_, cur):
        cur.execute("""
            WITH loads AS (
                SELECT t.bus_id, t.trip_id, MAX(pc.recorded_at) AS measured_at,
                       SUM(pc.boarding_count - pc.alighting_count) AS passengers
                FROM Trips t JOIN PassengerCounts pc USING (trip_id)
                GROUP BY t.bus_id, t.trip_id
            ), ranked AS (
                SELECT *, ROW_NUMBER() OVER (
                    PARTITION BY bus_id ORDER BY measured_at DESC, trip_id DESC
                ) AS rn FROM loads
            )
            SELECT bus_id, trip_id, measured_at, passengers,
                   ROUND(100 * passengers / capacity, 2) AS percentage
            FROM ranked JOIN Buses USING (bus_id) WHERE rn = 1
        """)
        fleet = cur.fetchall()
        cur.execute("""
            SELECT route_id, MAX(occupancy_percentage) AS peak
            FROM vw_trip_occupancy GROUP BY route_id
        """)
        routes = cur.fetchall()
        cur.execute("""
            SELECT t.bus_id, t.trip_id, t.route_id, t.departure_time, t.trip_status,
                   SUM(v.boarding_count) AS boardings,
                   ROUND(AVG(v.occupancy_percentage), 2) AS avg_pct,
                   MAX(v.occupancy_percentage) AS peak_pct
            FROM Trips t JOIN vw_trip_occupancy v ON t.trip_id = v.trip_id
            GROUP BY t.bus_id, t.trip_id, t.route_id, t.departure_time, t.trip_status
            ORDER BY t.departure_time DESC, t.trip_id DESC
        """)
        return {"fleet": fleet, "routes": routes, "history": cur.fetchall()}
