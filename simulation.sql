USE bosphoroute_istanbul;
-- Demo-only extensions. The existing eight operational tables stay intact.
CREATE TABLE IF NOT EXISTS SimulationClock (
  id TINYINT PRIMARY KEY, phase ENUM('ready','running','paused','finished') NOT NULL,
  sim_time DATETIME(6) NOT NULL, anchor_utc DATETIME(6) NOT NULL,
  speed INT NOT NULL, generation INT NOT NULL DEFAULT 0,
  CHECK (id=1), CHECK (speed IN (1,10,30,60,120))
) ENGINE=InnoDB;
INSERT IGNORE INTO SimulationClock(id,phase,sim_time,anchor_utc,speed)
 VALUES(1,'ready','2026-12-14 17:00:00',UTC_TIMESTAMP(6),60);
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
