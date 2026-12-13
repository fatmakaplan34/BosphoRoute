"""Read-only MySQL checks. Run during a demo or at 22:00, before reset."""
from db import db_cursor

with db_cursor() as (_, cur):
    cur.execute("SELECT phase,sim_time,speed FROM SimulationClock WHERE id=1")
    clock = cur.fetchone()
    assert clock['phase'] != 'ready', 'Start the simulation first'
    cur.execute("""SELECT t.route_id,t.trip_status,t.departure_time,t.arrival_time,
                          COUNT(p.count_id) AS readings,
                          SUM(p.boarding_count-p.alighting_count) AS passengers
                   FROM SimulationTrips s JOIN Trips t USING(trip_id)
                   LEFT JOIN PassengerCounts p ON p.trip_id=t.trip_id
                   GROUP BY t.trip_id""")
    trips = cur.fetchall()
    active = []
    for t in trips:
        if t['arrival_time'] <= clock['sim_time']:
            assert t['trip_status']=='Completed' and t['passengers']==0
        elif t['departure_time'] <= clock['sim_time']:
            assert t['trip_status']=='In Progress' and t['readings']>0
            active.append(t['route_id'])
        else:
            assert t['trip_status']=='Scheduled' and t['readings']==0
    assert len(active)==len(set(active))==(0 if clock['phase']=='finished' else 9)
    cur.execute("""SELECT COUNT(*) AS errors FROM SimulationEvents e
        LEFT JOIN PassengerCounts p USING(trip_id,route_stop_id)
        WHERE (e.due_at<=%s) <> (p.count_id IS NOT NULL)
           OR p.recorded_at<>e.due_at OR p.boarding_count<>e.boardings
           OR p.alighting_count<>e.alightings""",(clock['sim_time'],))
    assert cur.fetchone()['errors']==0
    cur.execute("""SELECT COUNT(*) AS errors FROM vw_trip_occupancy
                   JOIN SimulationTrips USING(trip_id)
                   WHERE passengers_on_board NOT BETWEEN 0 AND capacity""")
    assert cur.fetchone()['errors']==0
    cur.execute("SELECT COUNT(*) AS total FROM SimulationSnapshots")
    snapshots=cur.fetchone()['total']
    assert snapshots==9*(clock['sim_time'].hour-17)
    print(clock, len(trips), 'trips', len(active), 'active',
          sum(t['readings'] for t in trips), 'counts', snapshots, 'snapshots')
