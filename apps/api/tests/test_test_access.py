"""Who may see, take and publish a test, and when a student gets to see the answers."""

import asyncio
import uuid

import pytest

from app.core.db import ConceptRow, get_session_context
from tests.conftest import CLIENT_HEADERS

QUESTIONS = [
    {
        "id": "q1",
        "type": "mcq",
        "prompt": "How many usable hosts does a /30 have?",
        "options": ["2", "4"],
        "answer": "2",
        "conceptId": "c1",
        "metadata": {"calculation": "cidr_usable_hosts", "expected_hosts": 2},
    },
    {"id": "q2", "type": "short", "prompt": "Name the FIFO structure.", "answer": "Queue", "conceptId": "c1"},
]


async def register(client, role):
    r = await client.post(
        f"/auth/register/{role}",
        json={"name": f"Some {role}", "email": f"{uuid.uuid4().hex}@example.test", "password": "password123"},
    )
    return {"Authorization": f"Bearer {r.json()['accessToken']}"}


@pytest.fixture
async def school(client):
    """A classroom with one published test, one student in it and one outside it."""
    teacher, member, outsider = [await register(client, role) for role in ("teacher", "student", "student")]
    room = (await client.post("/classrooms", json={"name": "Networks", "subject": "CS"}, headers=teacher)).json()
    joined = await client.post("/classrooms/join", json={"joinCode": room["joinCode"]}, headers=member)
    assert joined.status_code == 200
    body = {"title": "Quiz", "classroomId": room["id"], "status": "published", "questions": QUESTIONS}
    test = (await client.post("/tests", json=body, headers=teacher)).json()
    return {"teacher": teacher, "member": member, "outsider": outsider, "room": room, "test": test}


async def test_student_sees_answers_only_after_submitting(client, school):
    url, member = f"/tests/{school['test']['id']}", school["member"]

    async def questions_seen():
        one = (await client.get(url, headers=member)).json()["questions"]
        listed = (await client.get("/tests", headers=member)).json()[0]["questions"]
        assert one == listed
        return one

    for q in await questions_seen():
        assert q["prompt"] and not {"answer", "metadata"} & q.keys()

    result = (await client.post(f"{url}/submit", json={"answers": {"q1": "4", "q2": "queue"}}, headers=member)).json()
    assert result["correct"] == ["q2"] and result["incorrect"] == ["q1"]
    assert result["correctAnswers"] == {"q1": "2", "q2": "Queue"}
    assert [q["answer"] for q in await questions_seen()] == ["2", "Queue"]

    # The teacher always sees them
    assert (await client.get(url, headers=school["teacher"])).json()["questions"] == QUESTIONS


async def test_only_enrolled_students_can_submit_and_only_once_published(client, school):
    url = f"/tests/{school['test']['id']}"
    answers = {"answers": {"q1": "2"}}
    assert (await client.post(f"{url}/submit", json=answers, headers=school["outsider"])).status_code == 403
    assert (await client.post(f"{url}/submit", json=answers, headers=school["teacher"])).status_code == 403

    r = await client.patch(url, json={"status": "draft"}, headers=school["teacher"])
    assert r.status_code == 200, r.text
    assert (await client.post(f"{url}/submit", json=answers, headers=school["member"])).status_code == 404


async def test_empty_test_can_be_drafted_but_not_published(client, school):
    teacher = school["teacher"]
    body = {"title": "Empty", "classroomId": school["room"]["id"], "questions": []}
    assert (await client.post("/tests", json={**body, "status": "published"}, headers=teacher)).status_code == 400

    draft = await client.post("/tests", json={**body, "status": "draft"}, headers=teacher)
    assert draft.status_code == 201
    r = await client.patch(f"/tests/{draft.json()['id']}", json={"status": "published"}, headers=teacher)
    assert r.status_code == 400


async def test_no_due_date_is_made_up(client, school):
    base = {"title": "Quiz", "classroomId": school["room"]["id"], "questions": QUESTIONS, "status": "published"}
    for extra in ({}, {"due": ""}):
        test = (await client.post("/tests", json={**base, **extra}, headers=school["teacher"])).json()
        assert test["due"] == "" and test["dueAt"] is None
    notices = (await client.get("/notifications", headers=school["member"])).json()
    assert not any("Due" in n["message"] for n in notices)


async def test_teacher_cannot_join_a_classroom_as_a_student(client, school):
    code = {"joinCode": school["room"]["joinCode"]}
    assert (await client.post("/classrooms/join", json=code, headers=await register(client, "teacher"))).status_code == 403


async def test_a_test_can_only_be_taken_once(client, school):
    async def submit(answer):
        url = f"/tests/{school['test']['id']}/submit"
        return await client.post(url, json={"answers": {"q1": answer}}, headers=school["member"])

    # Two at the same moment, then one that has seen the answers
    assert sorted(r.status_code for r in await asyncio.gather(submit("4"), submit("4"))) == [200, 409]
    assert (await submit("2")).status_code == 409
    [mine] = (await client.get("/submissions", headers=school["member"])).json()
    assert mine["score"] == 0

    board = (await client.get("/analytics/teacher-dashboard", headers=school["teacher"])).json()
    assert board["overview"]["completionRate"] == 100
    assert board["tests"][0]["submissionCount"] == 1 and board["tests"][0]["completionRate"] == 100
    assert board["students"][0]["testsCompleted"] == 1


async def test_teacher_sees_mastery_from_own_classrooms_only(client, school):
    async with get_session_context() as db:
        db.add(ConceptRow(id="c1", classroom_id=school["room"]["id"], name="Queues", normalized_name="queues"))
        await db.commit()
    await client.post(f"/tests/{school['test']['id']}/submit", json={"answers": {"q1": "2"}}, headers=school["member"])
    [row] = (await client.get("/analytics/payloads", headers=school["teacher"])).json()
    url = f"/analytics/payload/{row['studentId']}/{row['conceptId']}"
    assert (await client.get(url, headers=school["teacher"])).status_code == 200

    other = await register(client, "teacher")
    art = (await client.post("/classrooms", json={"name": "Art", "subject": "Art"}, headers=other)).json()
    await client.post("/classrooms/join", json={"joinCode": art["joinCode"]}, headers=school["member"])  # a shared student
    assert (await client.get("/analytics/summary", headers=other)).json() == []
    assert (await client.get("/analytics/payloads", headers=other)).json() == []
    assert (await client.get(url, headers=other)).status_code == 404


async def test_very_low_mastery_is_not_mistaken_for_a_fraction(client, school):
    student = (await client.get("/auth/me", headers=school["member"])).json()["id"]
    concept = f"c-{uuid.uuid4().hex}"
    async with get_session_context() as db:
        db.add(ConceptRow(id=concept, classroom_id=school["room"]["id"], name="Routing", normalized_name="routing"))
        await db.commit()

    payload = {"studentId": student, "conceptId": concept, "trend": "still_weak", "computedAt": "2026-01-01T00:00:00Z"}
    for fraction, percent, status in ((0.01, 1, "Needs Attention"), (0.8, 80, "Strong")):
        body = {**payload, "mastery": fraction}
        assert (await client.post("/analytics/payload", json=body, headers=CLIENT_HEADERS)).status_code == 204

        [row] = (await client.get("/analytics/payloads", headers=school["teacher"])).json()
        assert row["mastery"] == fraction
        mine = (await client.get("/analytics/mastery", headers=school["member"])).json()
        assert mine[concept]["mastery"] == percent
        dashboard = (await client.get("/analytics/teacher-dashboard", headers=school["teacher"])).json()
        [seen] = next(c for c in dashboard["concepts"] if c["id"] == concept)["students"]
        assert (seen["mastery"], seen["status"]) == (percent, status)
        assert dashboard["overview"]["averageMastery"] == percent
