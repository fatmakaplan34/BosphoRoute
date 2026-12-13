-- Synthetic backfill for the 36 original Istanbul demo vehicles only.
-- Run after istanbul_demo.sql. Use the same write procedures as FastAPI.
USE bosphoroute_istanbul;
DELIMITER $$
CREATE PROCEDURE seed_fleet_history_202612()
BEGIN
 DECLARE vehicle, line_id, cap, slot_no, stop_no, stops, rs_id, duration_s, journey INT;
 DECLARE onboard, off_count, on_count, goal, hub, elapsed_s INT; DECLARE noise BIGINT;
 DECLARE departure, arrival DATETIME;
 DECLARE demand_factor, fraction DOUBLE;
 SET vehicle=1;
 WHILE vehicle<=36 DO
   -- Four consecutive vehicle IDs per line in istanbul_demo.sql.
   SET line_id=CEIL(vehicle/4);
   SELECT capacity INTO cap FROM Buses WHERE bus_id=vehicle;
   SELECT COUNT(*) INTO stops FROM RouteStops WHERE route_id=line_id;
   SET slot_no=1;
   WHILE slot_no<=6 DO
     SET noise=CRC32(CONCAT('history/',vehicle,'/',slot_no));
     SET departure=TIMESTAMP(IF(slot_no<=4,'2026-12-11','2026-12-12'),
                    MAKETIME(ELT(slot_no,7,12,17,21,9,16),MOD(vehicle-1,4)*12+MOD(noise,9),0));
     SELECT ROUND(AVG(TIMESTAMPDIFF(SECOND,departure_time,arrival_time)) *
            ELT(slot_no,1.09,0.97,1.13,0.82,0.91,1.02) * (0.96+MOD(noise,9)/100))
       INTO duration_s FROM Trips WHERE route_id=line_id
       AND DATE(departure_time)='2026-12-13' AND trip_id<=63;
     SET arrival=TIMESTAMPADD(SECOND,duration_s,departure);
     IF NOT EXISTS (SELECT 1 FROM Trips WHERE bus_id=vehicle AND departure_time=departure) THEN
       CALL sp_schedule_trip(line_id,vehicle,departure,arrival,'Completed');
     END IF;
     SELECT trip_id INTO journey FROM Trips WHERE bus_id=vehicle AND departure_time=departure
       AND route_id=line_id AND arrival_time=arrival AND trip_status='Completed';
     IF journey IS NULL THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='Unexpected trip in demo slot'; END IF;
     SET demand_factor=ELT(slot_no,0.87,0.51,0.92,0.29,0.45,0.68)
                         * (0.87+MOD(noise DIV 17,22)/100);
     SET stop_no=1, onboard=0;
     WHILE stop_no<=stops DO
       SELECT rs.route_stop_id, bs.stop_name REGEXP 'Metro|Marmaray|Meydan|İskele|Üniversite|Taksim'
       INTO rs_id,hub FROM RouteStops rs JOIN BusStops bs USING(stop_id)
       WHERE rs.route_id=line_id AND rs.stop_order=stop_no;
       SET noise=CRC32(CONCAT(vehicle,'/',slot_no,'/',stop_no));
       SET fraction=(stop_no-1)/(stops-1);
       SET goal=ROUND(cap*demand_factor*(0.27+0.71*POW(SIN(PI()*fraction),0.85))
               *(0.92+MOD(noise,17)/100)+hub*3);
       SET off_count=LEAST(onboard,1+MOD(noise DIV 17,6)+hub*7+GREATEST(0,onboard-goal));
       SET on_count=LEAST(cap-onboard+off_count,GREATEST(0,goal-onboard+off_count));
       IF stop_no=stops THEN SET on_count=0,off_count=onboard; END IF;
       SET elapsed_s=ROUND(duration_s*(fraction+
         IF(stop_no IN (1,stops),0,(MOD(noise,31)-15)/100/(stops-1))));
       IF NOT EXISTS (SELECT 1 FROM PassengerCounts WHERE trip_id=journey AND route_stop_id=rs_id) THEN
         CALL sp_record_passenger_count(journey,rs_id,on_count,off_count,TIMESTAMPADD(SECOND,elapsed_s,departure));
       ELSE
         SELECT boarding_count,alighting_count INTO on_count,off_count FROM PassengerCounts
           WHERE trip_id=journey AND route_stop_id=rs_id;
       END IF;
       SET onboard=onboard+on_count-off_count, stop_no=stop_no+1;
     END WHILE;
     SET slot_no=slot_no+1, journey=NULL;
   END WHILE;
   SET vehicle=vehicle+1;
 END WHILE;
END$$
DELIMITER ;
CALL seed_fleet_history_202612();
DROP PROCEDURE seed_fleet_history_202612;

INSERT INTO RouteDemand(route_id,analysis_date,time_period,passenger_demand,average_occupancy)
SELECT s.route_id,s.day_key,s.period_key,SUM(s.boardings),ROUND(AVG(s.avg_pct),2)
FROM (
 SELECT t.route_id,t.trip_id,DATE(t.departure_time) day_key,
   CASE WHEN HOUR(t.departure_time)<10 THEN 'AM_PEAK'
        WHEN HOUR(t.departure_time)<16 THEN 'MIDDAY'
        WHEN HOUR(t.departure_time)<20 THEN 'PM_PEAK' ELSE 'NIGHT' END period_key,
   SUM(v.boarding_count) boardings, AVG(v.occupancy_percentage) avg_pct
 FROM Trips t JOIN vw_trip_occupancy v USING(trip_id)
 WHERE t.departure_time>='2026-12-11' AND t.departure_time<'2026-12-13'
 GROUP BY t.route_id,t.trip_id,t.departure_time
) s LEFT JOIN RouteDemand d ON d.route_id=s.route_id AND d.analysis_date=s.day_key AND d.time_period=s.period_key
WHERE d.demand_id IS NULL
GROUP BY s.route_id,s.day_key,s.period_key;
