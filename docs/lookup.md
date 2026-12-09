# Contextual AI Look up

## Glossed drop caps (0.4.0-private.15)

A glossed term that opens a section (for example 道 in Laozi) is drawn as the drop cap. It behaves like any
other reader text: a long press selects it (and can drag on into the line to highlight a passage), a quick tap
still opens its translation, anchored to the glyph. A selected or highlighted drop cap is tinted with the
passage. `qa/browser_gloss_dropcap.cjs` covers 360, 412 and 1280 px.

## Copyable pop-ups (0.4.0-private.13)

Translation and Look up pop-ups allow native text selection and copying.
Long-press inside a pop-up to select its text; a tap does not dismiss it while
that text remains selected. Closing the pop-up clears its selection.

Regression: `qa/browser_copy_popups.cjs` covers translation and AI explanations
at 360/412 px, native context-menu admission, selection and clipboard copy.
First shipped in 0.4.0-private.15: the private.13/.14 builds failed the host
lookup contract (`selIn` sat outside the VM-tested gloss block).

Long-press a word or short phrase, then choose **Look up**. The compact popover is
labelled **AI explanation**. It explains the term in its passage rather than
showing dictionary senses. Tapping a pre-authored glossary annotation still opens
that annotation; the long-press action never uses it as a fallback.

## The system Look up (0.4.0-private.46, wizard-agent-service issue 885)

Look up is a core WizardOS feature. Wisdom carries no copy of its own: no route,
no broker, no model and no credential. The reader asks the shell's shared app
service `WizardApp.lookup.explain({text, before, after})` (wizard-ux
`web/core/app-client.js`, `docs/COMPONENTS.md`), the same system Look up the Chats
selection menu uses. The shell sends it with the owner's session to the Agent
Service's `POST /wizard/v1/lookup/stream`, which asks the fast model of the owner's
own subscription (Claude, ChatGPT or Tinfoil; the main agent's first, then the next
connected one) and answers `{text, model}` or `{unavailable: true, reason}`.

- Only the selected words (≤128 characters, 8 words) and up to 800 characters of the
  same paragraph on each side cross. Never the chapter, highlights, notes or history.
- The popover shows **Explaining…** at once, then the validated answer (1–2
  sentences, ≤70 words). An answer from another fast model than Claude Haiku is
  labelled **Answered by <model>**.
- When nothing can answer, the popover shows the system's plain reason (for example
  "Look up needs a connected Claude, ChatGPT or Tinfoil subscription…"). Selecting
  Look up again asks again; failures are never cached.
- Opened outside Wizard, Look up says it works inside Wizard; on a Wizard whose shell
  predates `lookup.explain`, it asks the owner to update Wizard.
- Successes are cached in memory per chapter, edition, words and context. Dismissal,
  a newer selection, navigation and an edition change fence late answers.

The retired `/api/lookup`, `/api/lookup/stream` and the WordNet `/api/dictionary`
return 404. The Ask AI broker (`tools/discussion_broker.py`) serves only `/generate`.

## Verification

```sh
python3 -m unittest qa.test_lookup qa.test_discussion_broker qa.test_model_router -v
```

`qa.test_lookup` runs the actual reader functions through `qa/lookup-contract.cjs`
(system call with only the words and passage, any server-picked fast model, plain
reasons, cache, fences, input bounds) and checks the retired routes are gone.
Browser check of the pop-ups against a stand-in system Look up:

```sh
WISDOM_QA_CORE=<shared app-client.js> python3 -m qa.browser_lookup_fixture  # prints {url}
PLAYWRIGHT_DIR=<playwright> FIXTURE_URL=<url> EVIDENCE=<dir> node qa/browser_copy_popups.cjs
```
