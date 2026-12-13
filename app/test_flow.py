"""Read-only regression checks against the Istanbul demo."""
from fastapi.testclient import TestClient
from main import app


def test_flow():
    with TestClient(app) as c:
        trips = c.get('/trips').json()
        routes = c.get('/routes').json()
        for r in routes:
            rid = r['route_id']
            url = f'/routes/{rid}/stop-flow'
            totals = c.get(url).json()['stops_flow']
            assert all(s['cumulative_passenger_load'] is None for s in totals)
            for t in (t for t in trips if t['route_id'] == rid):
                tid = t['trip_id']
                data = c.get(url, params={'trip_id': tid}).json()
                occ = c.get(f'/trips/{tid}/live-occupancy').json()
                onboard = 0
                for s, raw in zip(data['stops_flow'], totals):
                    assert s['total_boardings'] == raw['total_boardings']
                    assert s['total_alightings'] == raw['total_alightings']
                    if s['trip_boardings'] is None:
                        assert s['trip_alightings'] is s['cumulative_passenger_load'] is None
                        continue
                    onboard += s['trip_boardings'] - s['trip_alightings']
                    assert s['cumulative_passenger_load'] == onboard
                assert onboard == occ['current_passengers']
                assert data['selected_bus']['current_passengers'] == (onboard if occ['last_stop_order'] else None)
                if r['route_number']=='59R':
                    print(t['departure_time'], onboard, data['stops_flow'][-1]['cumulative_passenger_load'])
            other = next(t for t in trips if t['route_id'] != rid)
            assert c.get(url, params={'trip_id': other['trip_id']}).status_code == 404
        print(len(routes), 'routes', len(trips), 'trips OK')


if __name__ == '__main__':
    test_flow()
