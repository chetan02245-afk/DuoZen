from locust import HttpUser, task, between
import hashlib
import hmac
import os
import time
import uuid


class DuoZenLoadUser(HttpUser):
    """
    Simulates 1000+ concurrent DuoZen users checking health, Daily Drop,
    and submitting HMAC-signed game turns.
    Run: locust -f infra/locust/locustfile.py -u 1000 -r 50 --host=https://api.duozen.com
    """
    wait_time = between(1.0, 3.0)

    def on_start(self):
        self.token = os.getenv("LOADTEST_JWT", "")
        self.hmac_key = os.getenv("LOADTEST_HMAC_KEY", "")
        self.user_id = os.getenv("LOADTEST_USER_ID", str(uuid.uuid4()))
        self.session_id = os.getenv("LOADTEST_SESSION_ID", str(uuid.uuid4()))
        self.headers = {"Authorization": f"Bearer {self.token}"} if self.token else {}

    @task(3)
    def health_check(self):
        self.client.get("/health")

    @task(2)
    def fetch_daily(self):
        if not self.token:
            return
        self.client.get("/api/daily/current", headers=self.headers)

    @task(1)
    def fetch_session_state(self):
        if not self.token:
            return
        self.client.get(f"/api/game/state/{self.session_id}", headers=self.headers)

    def sign_answer(self, answer: str, question_id: str):
        ts = int(time.time() * 1000)
        payload = f"{answer}|{self.session_id}|{self.user_id}|{ts}".encode("utf-8")
        digest = hmac.new(self.hmac_key.encode("utf-8"), payload, hashlib.sha256).hexdigest()
        return {
            "sessionId": self.session_id,
            "questionId": question_id,
            "answer": answer,
            "timestamp": ts,
            "hmac": digest,
        }
