"""AI Look up is the system's (WizardApp.lookup.explain, wizard-agent-service issue 885): Wisdom carries no copy.

Synthetic evidence, no paid or live inference.
"""
import json
from pathlib import Path
import subprocess
import threading
import unittest
import urllib.error
import urllib.request

import server

ROOT = Path(__file__).resolve().parents[1]


class LookupContract(unittest.TestCase):
    def test_reader_uses_the_system_look_up(self):
        run = subprocess.run(['node', 'qa/lookup-contract.cjs'], cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stdout + run.stderr)
        print(run.stdout.strip())

    def test_no_look_up_model_route_or_broker_of_its_own(self):
        self.assertFalse((ROOT / 'lookup.py').exists())
        for name in ('server.py', 'Dockerfile', 'tools/discussion_broker.py'):
            text = (ROOT / name).read_text()
            self.assertNotIn('lookup.py', text, name)
            self.assertNotIn("'/lookup'", text, name)
        self.assertNotIn('look-up:', (ROOT / 'wizard.md').read_text(), 'no model of its own for Look up')


class HttpContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.thread = threading.Thread(target=cls.http.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = 'http://127.0.0.1:' + str(cls.http.server_port)

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.thread.join()

    def status(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode()
        req = urllib.request.Request(self.url + path, data=data, headers={'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(req) as resp:
                return resp.status
        except urllib.error.HTTPError as exc:
            exc.close()
            return exc.code

    def test_retired_routes_are_gone(self):
        for path in ('/api/lookup', '/api/lookup/stream'):
            self.assertEqual(self.status(path, {'text': 'ontology'}), 404, path)
        self.assertEqual(self.status('/api/dictionary?q=ontology'), 404)


if __name__ == '__main__':
    unittest.main()
