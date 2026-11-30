from stintcast.fetch import pages


def test_pages_cover_every_row_once():
    assert pages(0) == []
    assert pages(1) == [0]
    assert pages(100) == [0]
    assert pages(101) == [0, 100]
    assert pages(921) == [0, 100, 200, 300, 400, 500, 600, 700, 800, 900]
