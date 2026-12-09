"""Disposable Look up browser fixture: the real server.py and reader with a stand-in for the system Look up.

Run as python -m qa.browser_lookup_fixture (WISDOM_QA_CORE=<shared app-client.js>).
Wisdom has no Look up route of its own: the reader asks WizardApp.lookup.explain (wizard-agent-service issue 885).
Outside a Wizard shell that answers "open inside Wizard", so this fixture serves the shared app-client with a
stand-in `lookup.explain` that answers ANSWER after a short pause and records what it was sent in window.__lookups.
No model call.
"""
import hashlib
import json
import os
from http.server import ThreadingHTTPServer
from pathlib import Path
import signal
import tempfile
import threading

ANSWER = ('Here the word names the specific idea the passage is discussing, read in its '
          'own context. It points at what the author means in this sentence.')
STAND_IN = '''
;(() => { const real = window.WizardApp; if (!real) return; window.__lookups = [];
  const explain = q => { window.__lookups.push(q); return new Promise(r => setTimeout(() => r({ text: %s, model: 'claude-haiku-4-5' }), 400)); };
  const app = Object.create(real); Object.defineProperty(app, 'lookup', { value: Object.freeze({ explain }) }); window.WizardApp = app; })();
''' % json.dumps(ANSWER)


def main():
    core = Path(os.environ['WISDOM_QA_CORE']).read_bytes() + STAND_IN.encode()
    with tempfile.TemporaryDirectory(prefix='wisdom-lookup-') as tmp:
        os.environ.update(WISDOM_DATA=tmp+'/data', WISDOM_LIBRARY=tmp+'/media',
                          WISDOM_SEED_STARTER='1', WISDOM_ADMIT='disabled', WISDOM_BASE='')
        os.environ.pop('WISDOM_COLLECTION_SOURCE', None)
        os.environ.pop('WISDOM_WIZARD_ORIGIN', None)
        import library
        import server
        from qa.test_library_scope import multi_bundle
        server.init()
        with server.db() as c:
            b = library.stage(c, multi_bundle())
            library.action(c, {'id': b['id'], 'action': 'enable'})

        class Handler(server.Handler):
            def do_GET(self):
                if self.path == '/wizard-os-home/core/app-client.js':
                    return self.send(200, core, 'application/javascript')
                return super().do_GET()
        http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        signal.signal(signal.SIGINT, lambda *_: stop.set())
        print(json.dumps({'url': 'http://127.0.0.1:'+str(http.server_port)+'/',
                          'core_sha256': hashlib.sha256(core).hexdigest()}), flush=True)
        try:
            stop.wait()
        finally:
            http.shutdown(); http.server_close()


if __name__ == '__main__':
    main()
