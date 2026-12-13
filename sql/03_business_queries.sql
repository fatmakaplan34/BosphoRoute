USE bosphoroute_istanbul;
SELECT DATABASE(), VERSION();
SELECT (SELECT COUNT(*) FROM BusRoutes) AS routes,
 (SELECT COUNT(*) FROM BusStops) AS stops,
 (SELECT COUNT(*) FROM RouteStops) AS memberships,
 (SELECT COUNT(*) FROM Buses) AS buses,
 (SELECT COUNT(*) FROM Trips) AS trips,
 (SELECT COUNT(*) FROM PassengerCounts) AS readings,
 (SELECT COUNT(*) FROM RouteDemand) AS snapshots,
 (SELECT COUNT(*) FROM BusAllocations) AS allocations;

-- Q1
SELECT r.route_number, t.trip_id, b.registration_number,
 t.departure_time, COUNT(p.count_id) AS readings,
 SUM(p.boarding_count) AS boarded, SUM(p.alighting_count) AS exited
FROM Trips t JOIN Buses b USING(bus_id)
JOIN BusRoutes r USING(route_id)
LEFT JOIN PassengerCounts p USING(trip_id)
WHERE r.route_number='59R' AND t.trip_status='Completed'
GROUP BY r.route_number,t.trip_id,b.registration_number,t.departure_time
ORDER BY t.departure_time,t.trip_id LIMIT 5;

-- Q2
SET @trip=(SELECT MIN(t.trip_id) FROM Trips t JOIN BusRoutes r USING(route_id)
 WHERE r.route_number='59R' AND t.trip_status='Completed');
SELECT trip_id,stop_order,stop_name,boarding_count,alighting_count,
 SUM(boarding_count-alighting_count) OVER
 (PARTITION BY trip_id ORDER BY stop_order ROWS UNBOUNDED PRECEDING) AS load_now,
 capacity,occupancy_percentage
FROM vw_trip_occupancy WHERE trip_id=@trip ORDER BY stop_order;

-- Q3
WITH totals AS (
 SELECT rs.route_id,rs.stop_id,SUM(p.boarding_count) AS n
 FROM RouteStops rs JOIN PassengerCounts p USING(route_stop_id)
 JOIN Trips t USING(trip_id) WHERE t.trip_status='Completed'
 GROUP BY rs.route_id,rs.stop_id
), ranked AS (
 SELECT totals.*, DENSE_RANK() OVER
 (PARTITION BY route_id ORDER BY n DESC) AS pos FROM totals
)
SELECT r.route_number,s.stop_name,n,pos FROM ranked
JOIN BusRoutes r USING(route_id) JOIN BusStops s USING(stop_id)
WHERE pos<=3 ORDER BY r.route_number,pos,s.stop_id;

-- Q4
WITH per_trip AS (
 SELECT t.trip_id, SUM(v.boarding_count) AS n,
 AVG(v.occupancy_percentage) AS mean_pct,MAX(v.occupancy_percentage) AS peak
 FROM Trips t JOIN vw_trip_occupancy v USING(trip_id)
 JOIN BusRoutes r ON r.route_id=t.route_id
 WHERE r.route_number='59R' AND t.departure_time>='2026-12-11 16:00'
 AND t.departure_time<'2026-12-11 20:00' GROUP BY t.trip_id
)
SELECT COUNT(*) AS trips, SUM(n) AS boardings,
 ROUND(AVG(mean_pct),2) AS avg_pct,MAX(peak) AS peak_pct FROM per_trip;

-- Q5
SELECT b.registration_number, COUNT(t.trip_id) AS trips,
 COUNT(v.trip_id) AS measured, MAX(v.peak) AS peak_pct
FROM Buses b LEFT JOIN Trips t USING(bus_id)
LEFT JOIN (SELECT trip_id,MAX(occupancy_percentage) AS peak
 FROM vw_trip_occupancy GROUP BY trip_id) v USING(trip_id)
GROUP BY b.bus_id,b.registration_number ORDER BY b.registration_number;

-- Q6
SELECT r.route_number, COUNT(*) AS conflicts
FROM PassengerCounts p JOIN Trips t USING(trip_id)
JOIN RouteStops rs USING(route_stop_id)
JOIN BusRoutes r ON r.route_id=t.route_id
WHERE t.route_id<>rs.route_id GROUP BY r.route_number;

-- Q7
SELECT s.route_number,s.service_hour,s.min_trips_per_hour,
 s.actual_trips_per_hour FROM vw_route_service_status s
WHERE s.service_status='BELOW_MINIMUM'
ORDER BY s.service_hour,s.route_number LIMIT 10;

-- Q8
SELECT r.route_number, t.trip_id, COUNT(p.count_id) AS readings,
 SUM(p.boarding_count-p.alighting_count) AS on_board
FROM SimulationTrips st JOIN Trips t USING(trip_id)
JOIN BusRoutes r USING(route_id) LEFT JOIN PassengerCounts p USING(trip_id)
WHERE t.trip_status='In Progress'
GROUP BY r.route_number,t.trip_id ORDER BY r.route_number;

-- Q9
SELECT r.route_number,SUM(p.boarding_count) AS boardings,
 SUM(p.alighting_count) AS alightings
FROM BusRoutes r JOIN Trips t USING(route_id)
JOIN PassengerCounts p USING(trip_id)
WHERE t.trip_status='Completed' GROUP BY r.route_number ORDER BY r.route_number;
