USE bosphoroute_istanbul;
SELECT COUNT(*) AS buses, MIN(trips) AS min_trips, MAX(trips) AS max_trips FROM
 (SELECT b.bus_id,COUNT(DISTINCT p.trip_id) trips FROM Buses b
 LEFT JOIN Trips t ON t.bus_id=b.bus_id AND t.trip_status='Completed'
 LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id GROUP BY b.bus_id) x;
SELECT COUNT(*) AS counts_total FROM PassengerCounts;
SELECT COUNT(*) AS invalid_load FROM vw_trip_occupancy WHERE passengers_on_board NOT BETWEEN 0 AND capacity;
SELECT COUNT(*) AS overlapping_trips FROM Trips a JOIN Trips b ON a.bus_id=b.bus_id AND a.trip_id<b.trip_id
AND a.departure_time<b.arrival_time AND b.departure_time<a.arrival_time;
SELECT COUNT(*) AS incomplete FROM (
 SELECT t.trip_id FROM Trips t JOIN RouteStops rs USING(route_id)
 LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id AND p.route_stop_id=rs.route_stop_id
 WHERE t.trip_status='Completed' GROUP BY t.trip_id
 HAVING COUNT(*)<>COUNT(p.count_id) OR SUM(p.boarding_count-p.alighting_count)<>0
) x;
SELECT DATE(departure_time) AS day, HOUR(departure_time) AS hour, COUNT(*) AS trips,
 ROUND(AVG(avg_pct),2) AS avg_occupancy, ROUND(AVG(peak_pct),2) AS avg_peak
FROM Trips JOIN (SELECT trip_id, AVG(occupancy_percentage) avg_pct, MAX(occupancy_percentage) peak_pct
 FROM vw_trip_occupancy GROUP BY trip_id) v USING(trip_id)
WHERE departure_time<'2026-12-13' GROUP BY day,hour ORDER BY day,hour;
