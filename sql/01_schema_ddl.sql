-- BosphoRoute | Run once on a clean MySQL 8.4 instance.
CREATE DATABASE bosphoroute_istanbul
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE bosphoroute_istanbul;







-- ============================================================
-- 1. BusRoutes
-- BR-11: min_trips_per_hour stores the minimum hourly service.
-- ============================================================
CREATE TABLE BusRoutes (
    route_id INT AUTO_INCREMENT PRIMARY KEY,
    route_number VARCHAR(20) NOT NULL,
    route_name VARCHAR(100) NOT NULL,
    start_point VARCHAR(100) NOT NULL,
    end_point VARCHAR(100) NOT NULL,
    status ENUM('Active', 'Inactive', 'Suspended', 'Unknown')
        NOT NULL DEFAULT 'Unknown',
    min_trips_per_hour INT NOT NULL,
    CONSTRAINT uq_busroutes_route_number UNIQUE (route_number),
    CONSTRAINT chk_busroutes_min_trips CHECK (min_trips_per_hour > 0)
) ENGINE=InnoDB;

-- ============================================================
-- 2. Buses
-- ============================================================
CREATE TABLE Buses (
    bus_id INT AUTO_INCREMENT PRIMARY KEY,
    registration_number VARCHAR(20) NOT NULL,
    capacity INT NOT NULL,
    bus_type VARCHAR(30) NOT NULL,
    status ENUM('Active', 'Maintenance', 'Inactive', 'Unknown')
        NOT NULL DEFAULT 'Unknown',
    CONSTRAINT uq_buses_registration_number UNIQUE (registration_number),
    CONSTRAINT chk_buses_capacity CHECK (capacity > 0)
) ENGINE=InnoDB;

-- ============================================================
-- 3. BusStops
-- ============================================================
CREATE TABLE BusStops (
    stop_id INT AUTO_INCREMENT PRIMARY KEY,
    stop_name VARCHAR(100) NOT NULL,
    latitude DECIMAL(9,6) NOT NULL,
    longitude DECIMAL(9,6) NOT NULL,
    location_description VARCHAR(255) NULL,
    CONSTRAINT chk_bus_stops_latitude CHECK (latitude BETWEEN -90 AND 90),
    CONSTRAINT chk_bus_stops_longitude CHECK (longitude BETWEEN -180 AND 180)
) ENGINE=InnoDB;

-- ============================================================
-- 4. Trips
-- arrival_time is NOT NULL because BR-07 overlap checks need
-- a complete [departure_time, arrival_time) time interval.
-- ============================================================
CREATE TABLE Trips (
    trip_id INT AUTO_INCREMENT PRIMARY KEY,
    route_id INT NOT NULL,
    bus_id INT NOT NULL,
    departure_time DATETIME NOT NULL,
    arrival_time DATETIME NOT NULL,
    trip_status ENUM('Scheduled', 'In Progress', 'Completed', 'Cancelled', 'Unknown')
        NOT NULL DEFAULT 'Unknown',
    CONSTRAINT chk_trips_arrival_after_departure
        CHECK (arrival_time > departure_time),
    CONSTRAINT uq_trips_trip_route UNIQUE (trip_id, route_id),
    CONSTRAINT fk_trips_route
        FOREIGN KEY (route_id) REFERENCES BusRoutes(route_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_trips_bus
        FOREIGN KEY (bus_id) REFERENCES Buses(bus_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX idx_trips_bus_time (bus_id, departure_time, arrival_time),
    INDEX idx_trips_route_departure (route_id, departure_time)
) ENGINE=InnoDB;

-- ============================================================
-- 5. RouteStops
-- Junction table: BusRoutes M:N BusStops.
-- The composite UNIQUE key supports route/stop consistency checks.
-- ============================================================
CREATE TABLE RouteStops (
    route_stop_id INT AUTO_INCREMENT PRIMARY KEY,
    route_id INT NOT NULL,
    stop_id INT NOT NULL,
    stop_order INT NOT NULL,
    CONSTRAINT chk_route_stops_order CHECK (stop_order > 0),
    CONSTRAINT uq_route_stops_route_order UNIQUE (route_id, stop_order),
    CONSTRAINT uq_route_stops_route_stop UNIQUE (route_id, stop_id),
    CONSTRAINT uq_route_stops_id_route UNIQUE (route_stop_id, route_id),
    CONSTRAINT fk_route_stops_route
        FOREIGN KEY (route_id) REFERENCES BusRoutes(route_id)
        ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT fk_route_stops_stop
        FOREIGN KEY (stop_id) REFERENCES BusStops(stop_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX idx_route_stops_stop (stop_id)
) ENGINE=InnoDB;

-- ============================================================
-- 6. PassengerCounts
-- Lab 3 correction: route_stop_id replaces stop_id.
-- This ties a count to a stop occurrence on a particular route.
-- A trip/route-stop route match is checked by triggers and by
-- sp_record_passenger_count.
-- ============================================================
CREATE TABLE PassengerCounts (
    count_id INT AUTO_INCREMENT PRIMARY KEY,
    trip_id INT NOT NULL,
    route_stop_id INT NOT NULL,
    boarding_count INT NOT NULL,
    alighting_count INT NOT NULL,
    recorded_at DATETIME NOT NULL,
    CONSTRAINT chk_passenger_counts_boarding CHECK (boarding_count >= 0),
    CONSTRAINT chk_passenger_counts_alighting CHECK (alighting_count >= 0),
    CONSTRAINT uq_passenger_counts_trip_stop UNIQUE (trip_id, route_stop_id),
    CONSTRAINT fk_passenger_counts_trip
        FOREIGN KEY (trip_id) REFERENCES Trips(trip_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_passenger_counts_route_stop
        FOREIGN KEY (route_stop_id) REFERENCES RouteStops(route_stop_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX idx_passenger_counts_trip (trip_id),
    INDEX idx_passenger_counts_route_stop (route_stop_id)
) ENGINE=InnoDB;

-- ============================================================
-- 7. RouteDemand
-- Historical demand snapshots remain stored as real records.
-- ============================================================
CREATE TABLE RouteDemand (
    demand_id INT AUTO_INCREMENT PRIMARY KEY,
    route_id INT NOT NULL,
    analysis_date DATE NOT NULL,
    time_period VARCHAR(20) NOT NULL,
    passenger_demand INT NOT NULL,
    average_occupancy DECIMAL(5,2) NULL,
    CONSTRAINT chk_route_demand_passengers CHECK (passenger_demand >= 0),
    CONSTRAINT chk_route_demand_occupancy
        CHECK (average_occupancy IS NULL OR average_occupancy BETWEEN 0 AND 100),
    CONSTRAINT fk_route_demand_route
        FOREIGN KEY (route_id) REFERENCES BusRoutes(route_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX idx_route_demand_route_date (route_id, analysis_date)
) ENGINE=InnoDB;

-- ============================================================
-- 8. BusAllocations
-- BR-12: source and destination routes are stored separately.
-- ============================================================
CREATE TABLE BusAllocations (
    allocation_id INT AUTO_INCREMENT PRIMARY KEY,
    bus_id INT NOT NULL,
    source_route_id INT NOT NULL,
    destination_route_id INT NOT NULL,
    effective_from DATETIME NOT NULL,
    effective_until DATETIME NULL,
    allocation_status ENUM('Proposed', 'Approved', 'Active', 'Completed', 'Cancelled', 'Unknown')
        NOT NULL DEFAULT 'Unknown',
    reason VARCHAR(255) NULL,
    CONSTRAINT chk_bus_allocations_different_routes
        CHECK (source_route_id <> destination_route_id),
    CONSTRAINT chk_bus_allocations_effective_period
        CHECK (effective_until IS NULL OR effective_until > effective_from),
    CONSTRAINT fk_bus_allocations_bus
        FOREIGN KEY (bus_id) REFERENCES Buses(bus_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_bus_allocations_source_route
        FOREIGN KEY (source_route_id) REFERENCES BusRoutes(route_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT fk_bus_allocations_destination_route
        FOREIGN KEY (destination_route_id) REFERENCES BusRoutes(route_id)
        ON DELETE RESTRICT ON UPDATE RESTRICT,
    INDEX idx_bus_allocations_bus_period (bus_id, effective_from, effective_until),
    INDEX idx_bus_allocations_source_route (source_route_id),
    INDEX idx_bus_allocations_destination_route (destination_route_id)
) ENGINE=InnoDB;

-- ============================================================
-- Route consistency triggers for PassengerCounts.
-- The selected RouteStops row must belong to the trip's route.
-- ============================================================
DELIMITER $$

CREATE TRIGGER trg_passenger_counts_route_check_insert
BEFORE INSERT ON PassengerCounts
FOR EACH ROW
BEGIN
    DECLARE v_trip_route_id INT;
    DECLARE v_stop_route_id INT;

    SELECT route_id
      INTO v_trip_route_id
      FROM Trips
     WHERE trip_id = NEW.trip_id;

    SELECT route_id
      INTO v_stop_route_id
      FROM RouteStops
     WHERE route_stop_id = NEW.route_stop_id;

    IF v_trip_route_id <> v_stop_route_id THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'The selected route stop does not belong to this trip route';
    END IF;
END$$

CREATE TRIGGER trg_passenger_counts_route_check_update
BEFORE UPDATE ON PassengerCounts
FOR EACH ROW
BEGIN
    DECLARE v_trip_route_id INT;
    DECLARE v_stop_route_id INT;

    SELECT route_id
      INTO v_trip_route_id
      FROM Trips
     WHERE trip_id = NEW.trip_id;

    SELECT route_id
      INTO v_stop_route_id
      FROM RouteStops
     WHERE route_stop_id = NEW.route_stop_id;

    IF v_trip_route_id <> v_stop_route_id THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'The selected route stop does not belong to this trip route';
    END IF;
END$$

-- ============================================================
-- BR-07: schedule a trip only if the same bus has no overlapping
-- trip. Locking the bus row serializes concurrent scheduling
-- attempts for that bus. Application should call this procedure
-- instead of inserting directly into Trips.
-- ============================================================
CREATE PROCEDURE sp_schedule_trip(
    IN p_route_id INT,
    IN p_bus_id INT,
    IN p_departure_time DATETIME,
    IN p_arrival_time DATETIME,
    IN p_trip_status ENUM('Scheduled', 'In Progress', 'Completed', 'Cancelled', 'Unknown')
)
BEGIN
    DECLARE v_locked_bus_id INT;
    DECLARE v_overlap_count INT DEFAULT 0;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    DECLARE EXIT HANDLER FOR NOT FOUND
    BEGIN
        ROLLBACK;
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'The selected bus or route does not exist';
    END;

    IF p_arrival_time <= p_departure_time THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Arrival time must be later than departure time';
    END IF;

    START TRANSACTION;

    SELECT bus_id
      INTO v_locked_bus_id
      FROM Buses
     WHERE bus_id = p_bus_id
     FOR UPDATE;

    SELECT COUNT(*)
      INTO v_overlap_count
      FROM Trips
     WHERE bus_id = p_bus_id
       AND departure_time < p_arrival_time
       AND arrival_time > p_departure_time;

    IF v_overlap_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'This bus already has an overlapping trip';
    END IF;

    INSERT INTO Trips (
        route_id, bus_id, departure_time, arrival_time, trip_status
    )
    VALUES (
        p_route_id, p_bus_id, p_departure_time, p_arrival_time, p_trip_status
    );

    COMMIT;
END$$

-- ============================================================
-- BR-04: record passenger counts in route-stop order.
-- The bus row is locked so concurrent count submissions for
-- the same bus/trip are serialized. Counts must be entered in
-- stop order; later stops cannot already have a count.
-- Application should call this procedure, not INSERT directly.
-- ============================================================
CREATE PROCEDURE sp_record_passenger_count(
    IN p_trip_id INT,
    IN p_route_stop_id INT,
    IN p_boarding_count INT,
    IN p_alighting_count INT,
    IN p_recorded_at DATETIME
)
BEGIN
    DECLARE v_bus_id INT;
    DECLARE v_trip_route_id INT;
    DECLARE v_capacity INT;
    DECLARE v_stop_route_id INT;
    DECLARE v_stop_order INT;
    DECLARE v_previous_occupancy INT DEFAULT 0;
    DECLARE v_new_occupancy INT DEFAULT 0;
    DECLARE v_later_count INT DEFAULT 0;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    DECLARE EXIT HANDLER FOR NOT FOUND
    BEGIN
        ROLLBACK;
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'The selected trip or route stop does not exist';
    END;

    IF p_boarding_count < 0 OR p_alighting_count < 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Boarding and alighting counts cannot be negative';
    END IF;

    START TRANSACTION;

    SELECT bus_id, route_id
      INTO v_bus_id, v_trip_route_id
      FROM Trips
     WHERE trip_id = p_trip_id
     FOR UPDATE;

    SELECT capacity
      INTO v_capacity
      FROM Buses
     WHERE bus_id = v_bus_id
     FOR UPDATE;

    SELECT route_id, stop_order
      INTO v_stop_route_id, v_stop_order
      FROM RouteStops
     WHERE route_stop_id = p_route_stop_id;

    IF v_trip_route_id <> v_stop_route_id THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'The route stop does not belong to the selected trip route';
    END IF;

    SELECT COUNT(*)
      INTO v_later_count
      FROM PassengerCounts pc
      JOIN RouteStops rs ON rs.route_stop_id = pc.route_stop_id
     WHERE pc.trip_id = p_trip_id
       AND rs.stop_order > v_stop_order;

    IF v_later_count > 0 THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Passenger counts must be recorded in route stop order';
    END IF;

    SELECT COALESCE(SUM(pc.boarding_count - pc.alighting_count), 0)
      INTO v_previous_occupancy
      FROM PassengerCounts pc
      JOIN RouteStops rs ON rs.route_stop_id = pc.route_stop_id
     WHERE pc.trip_id = p_trip_id
       AND rs.stop_order < v_stop_order;

    SET v_new_occupancy =
        v_previous_occupancy + p_boarding_count - p_alighting_count;

    IF v_new_occupancy < 0 OR v_new_occupancy > v_capacity THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Passenger count would make occupancy negative or exceed bus capacity';
    END IF;

    INSERT INTO PassengerCounts (
        trip_id, route_stop_id, boarding_count, alighting_count, recorded_at
    )
    VALUES (
        p_trip_id, p_route_stop_id, p_boarding_count,
        p_alighting_count, p_recorded_at
    );

    COMMIT;
END$$

DELIMITER ;

-- ============================================================
-- Steve Conger Views (Lab 3)
-- ============================================================

-- 1. Occupancy after each recorded stop of each trip.
CREATE VIEW vw_trip_occupancy AS
SELECT
    t.trip_id,
    t.route_id,
    t.bus_id,
    rs.stop_order,
    bs.stop_name,
    pc.boarding_count,
    pc.alighting_count,
    SUM(pc.boarding_count - pc.alighting_count)
        OVER (
            PARTITION BY pc.trip_id
            ORDER BY rs.stop_order
            ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
        ) AS passengers_on_board,
    b.capacity,
    ROUND(
        100.0 * SUM(pc.boarding_count - pc.alighting_count)
            OVER (
                PARTITION BY pc.trip_id
                ORDER BY rs.stop_order
                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ) / b.capacity,
        2
    ) AS occupancy_percentage
FROM PassengerCounts pc
JOIN Trips t ON t.trip_id = pc.trip_id
JOIN Buses b ON b.bus_id = t.bus_id
JOIN RouteStops rs ON rs.route_stop_id = pc.route_stop_id
JOIN BusStops bs ON bs.stop_id = rs.stop_id;

-- 2. Historical demand summary by route.
CREATE VIEW vw_route_demand_summary AS
SELECT
    br.route_id,
    br.route_number,
    br.route_name,
    COUNT(rd.demand_id) AS demand_snapshot_count,
    COALESCE(SUM(rd.passenger_demand), 0) AS total_recorded_demand,
    ROUND(AVG(rd.passenger_demand), 2) AS average_passenger_demand,
    ROUND(AVG(rd.average_occupancy), 2) AS average_occupancy,
    MIN(rd.average_occupancy) AS lowest_occupancy,
    MAX(rd.average_occupancy) AS highest_occupancy
FROM BusRoutes br
LEFT JOIN RouteDemand rd ON rd.route_id = br.route_id
GROUP BY br.route_id, br.route_number, br.route_name;

-- 3. Bus utilization as scheduled trip count and scheduled minutes.
CREATE VIEW vw_bus_utilization AS
SELECT
    b.bus_id,
    b.registration_number,
    b.capacity,
    b.status,
    COUNT(t.trip_id) AS scheduled_trip_count,
    COALESCE(
        SUM(TIMESTAMPDIFF(MINUTE, t.departure_time, t.arrival_time)),
        0
    ) AS scheduled_trip_minutes
FROM Buses b
LEFT JOIN Trips t ON t.bus_id = b.bus_id
GROUP BY b.bus_id, b.registration_number, b.capacity, b.status;

-- 4. Compare each route's trips per observed hour with its minimum.
-- Hours are derived from all scheduled trip departure hours.
CREATE VIEW vw_route_service_status AS
SELECT
    br.route_id,
    br.route_number,
    hs.service_hour,
    br.min_trips_per_hour,
    COUNT(t.trip_id) AS actual_trips_per_hour,
    CASE
        WHEN COUNT(t.trip_id) >= br.min_trips_per_hour
            THEN 'MEETS_MINIMUM'
        ELSE 'BELOW_MINIMUM'
    END AS service_status
FROM BusRoutes br
CROSS JOIN (
    SELECT DISTINCT
        TIMESTAMP(DATE_FORMAT(departure_time, '%Y-%m-%d %H:00:00')) AS service_hour
    FROM Trips
) hs
LEFT JOIN Trips t
    ON t.route_id = br.route_id
   AND t.departure_time >= hs.service_hour
   AND t.departure_time < DATE_ADD(hs.service_hour, INTERVAL 1 HOUR)
GROUP BY
    br.route_id, br.route_number, hs.service_hour, br.min_trips_per_hour;

-- ============================================================
-- Simulation support

-- Demo-only extensions. The existing eight operational tables stay intact.
CREATE TABLE IF NOT EXISTS SimulationClock (
  id TINYINT PRIMARY KEY, phase ENUM('ready','running','paused','finished') NOT NULL,
  sim_time DATETIME(6) NOT NULL, anchor_utc DATETIME(6) NOT NULL,
  speed INT NOT NULL, generation INT NOT NULL DEFAULT 0,
  CHECK (id=1), CHECK (speed IN (1,10,30,60,120))
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS SimulationTrips (
  trip_id INT PRIMARY KEY, FOREIGN KEY(trip_id) REFERENCES Trips(trip_id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS SimulationEvents (
  trip_id INT NOT NULL, route_stop_id INT NOT NULL, due_at DATETIME NOT NULL,
  boardings INT NOT NULL, alightings INT NOT NULL,
  PRIMARY KEY(trip_id,route_stop_id), INDEX(due_at),
  FOREIGN KEY(trip_id) REFERENCES SimulationTrips(trip_id) ON DELETE CASCADE,
  FOREIGN KEY(route_stop_id) REFERENCES RouteStops(route_stop_id)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS SimulationSnapshots (
  demand_id INT PRIMARY KEY, FOREIGN KEY(demand_id) REFERENCES RouteDemand(demand_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- Verification
-- ============================================================
SHOW TABLES;

SELECT
    TABLE_NAME,
    COLUMN_NAME,
    COLUMN_TYPE,
    IS_NULLABLE,
    COLUMN_KEY,
    EXTRA
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = DATABASE()
ORDER BY TABLE_NAME, ORDINAL_POSITION;

SELECT
    TABLE_NAME,
    COLUMN_NAME,
    CONSTRAINT_NAME,
    REFERENCED_TABLE_NAME,
    REFERENCED_COLUMN_NAME
FROM INFORMATION_SCHEMA.KEY_COLUMN_USAGE
WHERE TABLE_SCHEMA = DATABASE()
  AND REFERENCED_TABLE_NAME IS NOT NULL
ORDER BY TABLE_NAME, CONSTRAINT_NAME, ORDINAL_POSITION;

SHOW FULL TABLES
WHERE TABLE_TYPE = 'VIEW';

SHOW PROCEDURE STATUS
WHERE Db = DATABASE();
