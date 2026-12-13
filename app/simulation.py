"""One shared MySQL clock; no timing or count writes depend on an open browser."""
import logging
from collections import defaultdict
from datetime import datetime, timedelta
from threading import Event, Thread
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel
from db import db_cursor

START = datetime(2026, 12, 14, 17)
END = START + timedelta(hours=5)
log = logging.getLogger(__name__)


class Control(BaseModel):
    action: Literal["start", "pause", "reset", "speed"]
    speed: Literal[1, 10, 30, 60, 120] = 60


def plan(cur):
    # Use the existing Friday stop profiles for each bus, not counts from
    # another bus or a list of UI fixtures. Serialize with sp_schedule_trip.
    cur.execute("SELECT bus_id FROM Buses WHERE status='Active' ORDER BY bus_id FOR UPDATE")
    available = {row['bus_id'] for row in cur.fetchall()}
    cur.execute("""
        SELECT t.route_id,t.bus_id,t.departure_time,t.arrival_time,b.capacity,
               p.route_stop_id,p.boarding_count,p.alighting_count,rs.stop_order
        FROM Trips t JOIN Buses b USING(bus_id)
        JOIN PassengerCounts p ON p.trip_id=t.trip_id
        JOIN RouteStops rs ON rs.route_stop_id=p.route_stop_id
        WHERE t.departure_time >= '2026-12-11' AND t.departure_time < '2026-12-12'
          AND t.trip_status='Completed' AND HOUR(t.departure_time) IN (17,21)
        ORDER BY t.route_id,t.bus_id,t.departure_time,rs.stop_order
    """)
    profiles = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for row in cur.fetchall():
        if row['bus_id'] in available:
            profiles[row['route_id']][row['bus_id']][row['departure_time'].hour].append(row)
    cur.execute("SELECT route_id FROM BusRoutes WHERE status='Active' ORDER BY route_id")
    lines = cur.fetchall()
    if not lines:
        raise HTTPException(409, 'No active routes.')
    events = []
    for index, line in enumerate(lines):
        rid = line['route_id']
        fleet = profiles[rid]
        candidates = [b for b, samples in fleet.items() if 17 in samples and 21 in samples]
        if not candidates:
            raise HTTPException(409, 'An active route has no bus with historical passenger counts.')
        sample = fleet[candidates[0]][17][0]
        seconds = (sample['arrival_time'] - sample['departure_time']).total_seconds()
        # Stagger the opening positions and keep service continuous to 22:00.
        departure = START - timedelta(seconds=round(seconds*(0.10+0.06*(index%9))))
        n = max(2, round((END-departure).total_seconds()/seconds))
        duration = (END-departure).total_seconds()/n
        for j in range(n):
            arrival = END if j==n-1 else departure+timedelta(seconds=round(duration))
            bus = None
            for k in range(len(candidates)):
                candidate = candidates[(j+k)%len(candidates)]
                cur.execute("""SELECT trip_id FROM Trips WHERE bus_id=%s
                    AND departure_time<%s AND arrival_time>%s LIMIT 1 FOR UPDATE""",
                            (candidate,arrival,departure))
                if not cur.fetchone():
                    bus = candidate
                    break
            if bus is None:
                raise HTTPException(409, 'No bus is available for the simulation without a scheduling conflict.')
            cur.execute("""INSERT INTO Trips(route_id,bus_id,departure_time,arrival_time,trip_status)
                        VALUES(%s,%s,%s,%s,'Scheduled')""", (rid,bus,departure,arrival))
            tid = cur.lastrowid
            cur.execute("INSERT INTO SimulationTrips VALUES(%s)", (tid,))
            stops = fleet[bus][21 if departure.hour>=20 else 17]
            load = 0
            factor = 0.84 if departure.hour==19 else 1
            for i, stop in enumerate(stops):
                due = departure + timedelta(seconds=round((arrival-departure).total_seconds()*i/(len(stops)-1)))
                off = min(load, round(stop['alighting_count']*factor))
                on = min(stop['capacity']-load+off,round(stop['boarding_count']*factor))
                if i==len(stops)-1:
                    off,on = load,0
                load += on-off
                events.append((tid,stop['route_stop_id'],due,on,off))
            departure = arrival
    cur.executemany("""INSERT INTO SimulationEvents
        (trip_id,route_stop_id,due_at,boardings,alightings) VALUES(%s,%s,%s,%s,%s)""",events)


def advance(cur, previous, now):
    # The clock row is locked. Counts, status changes and time are committed together.
    cur.execute("""
        INSERT INTO PassengerCounts(trip_id,route_stop_id,boarding_count,alighting_count,recorded_at)
        SELECT trip_id,route_stop_id,boardings,alightings,due_at
        FROM SimulationEvents WHERE due_at>%s AND due_at<=%s ORDER BY due_at,trip_id
    """,(previous,now))
    cur.execute("""UPDATE Trips t JOIN SimulationTrips s USING(trip_id)
        SET t.trip_status=IF(t.arrival_time<=%s,'Completed','In Progress')
        WHERE t.departure_time<=%s AND t.trip_status<>'Completed'""",(now,now))
    # Snapshot each completed hour using only the stops measured in it.
    for hour in range(START.hour,END.hour):
        start = START.replace(hour=hour)
        end = start + timedelta(hours=1)
        if not previous < end <= now:
            continue
        cur.execute("""
            SELECT route_id,SUM(total) AS boardings,ROUND(AVG(mean_pct),2) AS pct FROM (
                SELECT v.route_id,v.trip_id,SUM(v.boarding_count) total,
                       AVG(v.occupancy_percentage) mean_pct
                FROM vw_trip_occupancy v JOIN SimulationTrips st USING(trip_id)
                JOIN RouteStops rs ON rs.route_id=v.route_id AND rs.stop_order=v.stop_order
                JOIN PassengerCounts p ON p.trip_id=v.trip_id AND p.route_stop_id=rs.route_stop_id
                WHERE p.recorded_at>=%s AND p.recorded_at<%s GROUP BY v.route_id,v.trip_id
            ) q GROUP BY route_id
        """,(start,end))
        for row in cur.fetchall():
            cur.execute("""INSERT INTO RouteDemand(route_id,analysis_date,time_period,
                passenger_demand,average_occupancy) VALUES(%s,%s,%s,%s,%s)""",
                (row['route_id'],start.date(),start.strftime('%H:00'),row['boardings'],row['pct']))
            cur.execute("INSERT INTO SimulationSnapshots VALUES(%s)",(cur.lastrowid,))


def change(command=None):
    with db_cursor() as (_,cur):
        cur.execute('SELECT * FROM SimulationClock WHERE id=1 FOR UPDATE')
        state = cur.fetchone()
        cur.execute('SELECT UTC_TIMESTAMP(6) AS stamp')
        stamp = cur.fetchone()['stamp']
        phase, now, speed = state['phase'],state['sim_time'],state['speed']
        generation = state['generation']
        if command and command.action=='reset':
            cur.execute('DELETE p FROM PassengerCounts p JOIN SimulationTrips s USING(trip_id)')
            cur.execute('DELETE t FROM Trips t JOIN SimulationTrips s USING(trip_id)')
            cur.execute('DELETE d FROM RouteDemand d JOIN SimulationSnapshots s USING(demand_id)')
            phase,now,speed='ready',START,60
            generation += 1
        else:
            if phase=='running':
                elapsed = max(timedelta(),stamp-state['anchor_utc'])
                updated = min(END,now+elapsed*speed)
                advance(cur,now,updated)
                now = updated
                if now>=END:
                    phase='finished'
            elif not command:
                return phase
            if command:
                if command.action=='start' and phase in ('ready','paused'):
                    if phase=='ready':
                        plan(cur)
                        advance(cur,START-timedelta(hours=4),START)
                        generation += 1
                        cur.execute('SELECT UTC_TIMESTAMP(6) AS stamp')
                        stamp = cur.fetchone()['stamp']
                    phase='running'
                    speed=command.speed
                elif command.action=='pause' and phase=='running':
                    phase='paused'
                elif command.action=='speed':
                    speed=command.speed
        cur.execute("""UPDATE SimulationClock SET phase=%s,sim_time=%s,anchor_utc=%s,
                       speed=%s,generation=%s WHERE id=1""",(phase,now,stamp,speed,generation))
        return phase


def status():
    with db_cursor() as (_,cur):
        cur.execute("""SELECT phase,sim_time,speed,generation,
            IF(phase='running',GREATEST(0,TIMESTAMPDIFF(MICROSECOND,anchor_utc,UTC_TIMESTAMP(6))),0)
            AS tick_age_us FROM SimulationClock WHERE id=1""")
        result=cur.fetchone()
        cur.execute("""SELECT t.route_id,t.trip_id,t.trip_status,COUNT(p.count_id) AS readings,
            MAX(rs.stop_order) AS last_stop_order,
            ROUND(100*SUM(p.boarding_count-p.alighting_count)/b.capacity,2) AS percentage,
            SUM(p.boarding_count) AS boardings,SUM(p.boarding_count-p.alighting_count) AS passengers
            FROM SimulationTrips s JOIN Trips t USING(trip_id)
            JOIN Buses b ON b.bus_id=t.bus_id
            LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id
            LEFT JOIN RouteStops rs ON rs.route_stop_id=p.route_stop_id
            GROUP BY t.route_id,t.trip_id,t.trip_status,t.departure_time,b.capacity
            ORDER BY t.departure_time DESC""")
        result['trips']=cur.fetchall()
        if result['trips']:
            cur.execute("""SELECT rs.route_id,rs.stop_order,bs.stop_name FROM RouteStops rs
                           JOIN BusStops bs USING(stop_id)""")
            names={(r['route_id'],r['stop_order']): r['stop_name'] for r in cur.fetchall()}
            # Send only timing data for moving vehicles, never future passenger counts.
            cur.execute("""SELECT e.trip_id,e.due_at FROM SimulationEvents e
                           JOIN Trips t USING(trip_id) JOIN RouteStops rs USING(route_stop_id)
                           WHERE t.trip_status='In Progress' ORDER BY e.trip_id,rs.stop_order""")
            schedules = {}
            for event in cur.fetchall():
                schedules.setdefault(event['trip_id'], []).append(event['due_at'])
            for row in result['trips']:
                if row['trip_id'] in schedules:
                    row['stop_times'] = schedules[row['trip_id']]
                row['last_stop']=names.get((row['route_id'],row['last_stop_order']))
        return result


def install(app):
    stop = Event()
    wake = Event()

    def worker():
        while not stop.is_set():
            try:
                phase=change()
                delay=0.8 if phase=='running' else 8
            except Exception:
                log.exception('Simulation tick failed')
                delay=5
            wake.wait(delay)
            wake.clear()

    @app.on_event('startup')
    def startup():
        stop.clear()
        app.state.sim_worker=Thread(target=worker,daemon=True)
        app.state.sim_worker.start()

    @app.on_event('shutdown')
    def shutdown():
        stop.set()
        wake.set()
        app.state.sim_worker.join(5)

    @app.post('/simulation')
    def control(command: Control):
        change(command)
        wake.set()
        return status()

    app.get('/simulation')(status)
