from datetime import datetime, timedelta, timezone


async def test_api_timestamps_carry_a_timezone(client, teacher_headers):
    """Without an offset, browsers read UTC times as local time ("5h ago" for something that just happened)."""
    r = await client.post("/classrooms", json={"name": "Time Zones", "subject": "Geography"}, headers=teacher_headers)
    assert r.status_code == 201
    due = datetime(2030, 1, 1, 15, 30, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    t = await client.post(
        "/tests",
        json={"title": "T", "classroomId": r.json()["id"], "status": "draft", "dueAt": due.isoformat(), "questions": []},
        headers=teacher_headers,
    )
    assert t.status_code == 201, t.text

    dashboard = (await client.get("/analytics/teacher-dashboard", headers=teacher_headers)).json()
    item = next(x for x in dashboard["tests"] if x["id"] == t.json()["id"])
    assert datetime.fromisoformat(item["dueAt"]) == due
    created = datetime.fromisoformat(item["createdAt"])
    assert created.tzinfo is not None
    assert abs(datetime.now(timezone.utc) - created) < timedelta(minutes=1)
