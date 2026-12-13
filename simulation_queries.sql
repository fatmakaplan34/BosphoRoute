-- Run while the demo is playing. Repeat after pause to see the same counts.
USE bosphoroute_istanbul;
SELECT phase, sim_time, speed FROM SimulationClock;
SELECT r.route_number AS hat, b.registration_number AS plaka, t.trip_id,
       COUNT(p.count_id) AS sayim, MAX(p.recorded_at) AS son_sayim,
       SUM(p.boarding_count) AS binis, SUM(p.alighting_count) AS inis,
       SUM(p.boarding_count-p.alighting_count) AS yolcu,
       ROUND(100*SUM(p.boarding_count-p.alighting_count)/b.capacity,2) AS doluluk
FROM SimulationTrips st JOIN Trips t USING(trip_id)
JOIN BusRoutes r ON r.route_id=t.route_id
JOIN Buses b ON b.bus_id=t.bus_id
LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id
WHERE t.trip_status='In Progress'
GROUP BY r.route_number,b.registration_number,t.trip_id,b.capacity
ORDER BY r.route_number;

SELECT t.trip_status,COUNT(*) AS sefer FROM SimulationTrips st JOIN Trips t USING(trip_id)
GROUP BY t.trip_status;

SELECT r.route_number AS hat,d.analysis_date,d.time_period,d.passenger_demand,d.average_occupancy
FROM SimulationSnapshots ss JOIN RouteDemand d USING(demand_id)
JOIN BusRoutes r USING(route_id) ORDER BY d.time_period DESC,r.route_number;
