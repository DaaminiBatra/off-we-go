from app.services.hours import intervals_on, is_open_at, parse_opening_hours


def test_every_day():
    w = parse_opening_hours("Mo-Su 09:00-17:30")
    assert all(w[d] == [(540, 1050)] for d in range(7))


def test_closed_monday_and_split_hours():
    w = parse_opening_hours("Tu-Su 10:00-12:00,14:00-18:00")
    assert w[0] == []
    assert w[1] == [(600, 720), (840, 1080)]
    assert not is_open_at(w, 1, 750)
    assert is_open_at(w, 1, 900, duration=60)


def test_weekend_only_and_overrides():
    w = parse_opening_hours("Sa,Su 09:00-18:00")
    assert w[4] == [] and w[5] == [(540, 1080)]
    w2 = parse_opening_hours("Mo-Su 09:00-20:00; Su off")
    assert w2[6] == [] and w2[2] == [(540, 1200)]


def test_overnight_and_247():
    w = parse_opening_hours("Mo-Su 18:00-02:00")
    assert w[3] == [(1080, 1560)]
    assert parse_opening_hours("24/7")[0] == [(0, 1440)]


def test_unparseable_falls_back_to_default_window():
    assert parse_opening_hours("sunrise-sunset") is None
    assert intervals_on(None, 2) == [(540, 1080)]
