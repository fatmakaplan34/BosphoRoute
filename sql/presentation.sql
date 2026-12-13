-- Change only the route number to inspect a different line.
USE bosphoroute_istanbul;
SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci;
SET @line = '59R';
SELECT DATABASE() AS veritabani, VERSION() AS mysql_surumu;

-- Map header totals, completed trips only.
SELECT r.route_number AS hat, SUM(p.boarding_count) AS binis,
       SUM(p.alighting_count) AS inis
FROM BusRoutes r JOIN Trips t USING(route_id)
JOIN PassengerCounts p ON p.trip_id=t.trip_id
WHERE r.route_number=@line AND t.trip_status='Completed' GROUP BY r.route_number;

-- One row per trip. No measurement yields NULL, never an invented zero.
SELECT t.trip_id, t.departure_time AS kalkis, b.registration_number AS plaka,
       t.trip_status AS durum, SUM(p.boarding_count) AS binis,
       SUM(p.alighting_count) AS inis,
       SUM(p.boarding_count-p.alighting_count) AS son_yuk
FROM BusRoutes r JOIN Trips t USING(route_id) JOIN Buses b USING(bus_id)
LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id
WHERE r.route_number=@line
GROUP BY t.trip_id, t.departure_time, b.registration_number, t.trip_status
ORDER BY t.departure_time;

-- Select the same default trip as the UI or set @trip to a trip_id above.
SET @trip=(SELECT t.trip_id FROM Trips t JOIN BusRoutes r USING(route_id)
 WHERE r.route_number=@line ORDER BY
 (EXISTS (SELECT 1 FROM SimulationTrips st WHERE st.trip_id=t.trip_id)
 AND t.trip_status IN ('In Progress','Completed')) DESC, (t.trip_status='In Progress') DESC,
 (t.trip_status='Completed') DESC,t.departure_time DESC,t.trip_id DESC LIMIT 1);
SELECT rs.stop_order AS sira, bs.stop_name AS durak, v.boarding_count AS binis,
       v.alighting_count AS inis, v.passengers_on_board AS yuk
FROM Trips t JOIN RouteStops rs ON t.route_id=rs.route_id
JOIN BusStops bs ON bs.stop_id=rs.stop_id
LEFT JOIN vw_trip_occupancy v ON v.trip_id=t.trip_id AND v.stop_order=rs.stop_order
WHERE t.trip_id=@trip ORDER BY rs.stop_order;
