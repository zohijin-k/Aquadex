import { editorWasHere, readSession } from './specimen-storage.js?v=06dc4a7d6e25';

// What a page says while the server cannot be reached, with a way to ask again.
export function mountConnectionNotice() {
  const notice = document.getElementById('connection-notice');
  const message = notice.querySelector('p');
  const retry = notice.querySelector('button');
  const example = notice.querySelector('a');
  let askAgain;
  let asking = false;

  function setAsking(value) {
    asking = value;
    // Not `disabled`, which would take the keyboard's place on the page away.
    retry.setAttribute('aria-disabled', String(value));
    retry.textContent = value ? '연결하는 중' : '다시 시도';
  }

  function ask() {
    if (notice.hidden || asking) return;
    setAsking(true);
    askAgain();
  }

  retry.addEventListener('click', ask);
  window.addEventListener('online', ask);

  return {
    ask,
    show(text, onRetry, { offerExample = false } = {}) {
      askAgain = onRetry;
      setAsking(false);
      if (message.textContent !== text) message.textContent = text;
      if (example) example.hidden = !offerExample;
      notice.hidden = false;
    },
    hide() {
      notice.hidden = true;
      message.textContent = '';
    },
  };
}

// Whether the editor is signed in. For the editor, a server that does not answer is not the same as being signed
// out, so the page waits here, saying so, until there is an answer. A visitor has only the examples to see, and
// those need no server: null.
export async function settledSession(notice, onFailure) {
  const askOnReturn = () => { if (!document.hidden) notice.ask(); };
  document.addEventListener('visibilitychange', askOnReturn);
  try {
    for (;;) {
      try {
        const session = await readSession();
        notice.hide();
        return session;
      } catch {
        if (!editorWasHere()) return null;
        onFailure();
        await new Promise(resolve => {
          notice.show('내 도감에 연결하지 못했어요.', resolve, { offerExample: true });
        });
      }
    }
  } finally {
    document.removeEventListener('visibilitychange', askOnReturn);
  }
}
