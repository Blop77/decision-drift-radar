/** The project's settings: Confluence pages added by link, and the opt-in drift notifications. */
import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import Button from '@atlaskit/button/new';
import Heading from '@atlaskit/heading';
import SectionMessage from '@atlaskit/section-message';
import Textfield from '@atlaskit/textfield';
import { Inline, Stack } from '@atlaskit/primitives';
import { siteLink } from '../../../src/frontend/card-logic.js';
import { P, SiteLink } from './ui.jsx';

export function DriftNotificationSetting({ projectKey }) {
  const [setting, setSetting] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    invoke('getDriftNotificationSetting', { projectKey })
      .then((stored) => { if (active) setSetting(stored); })
      .catch(() => { if (active) setSetting({ ok: false }); });
    return () => { active = false; };
  }, [projectKey]);

  if (!setting) return null;
  if (!setting.ok) return <P>Could not load drift notification settings. Refresh to try again.</P>;
  if (!setting.canManage) return null;

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await invoke('setDriftNotificationSetting', { projectKey, enabled: !setting.enabled });
      if (updated.ok) setSetting({ ...setting, enabled: updated.enabled });
      else setError(updated.error);
    } catch {
      setError('Could not save the drift notification setting. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack space="space.100">
      <Heading size="small">Notify assignee and reporter when new drift is found</Heading>
      <P>
        Off by default. When enabled, Jira emails the issue’s assignee and reporter when an issue creation or edit
        first reveals a drift. The notification uses fixed text and sends no decision details. Recipients may receive
        the notice even when they cannot read the decision source. Radar checks their access when they open the issue panel.
      </P>
      <Inline space="space.100" alignBlock="center">
        <P>{setting.enabled ? 'Notifications are on' : 'Notifications are off'}</P>
        <Button onClick={save} isDisabled={saving}>
          {saving ? 'Saving…' : setting.enabled ? 'Turn off notifications' : 'Turn on notifications'}
        </Button>
      </Inline>
      {error && <SectionMessage appearance="error" title="Notification setting not saved"><P>{error}</P></SectionMessage>}
    </Stack>
  );
}

/** Confluence pages added to the project by link, so a decision page needn't mention the project key. */
export function LinkedPages({ projectKey, siteUrl, onChanged }) {
  const [state, setState] = useState(null);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

  const load = async () => {
    try {
      setState(await invoke('getLinkedPages', { projectKey }));
    } catch {
      setState({ ok: false });
    }
  };
  useEffect(() => { load(); }, [projectKey]);

  if (!state?.ok) return null;
  const run = async (action, payload, success) => {
    setBusy(true);
    setMessage(null);
    try {
      const response = await invoke(action, { projectKey, ...payload });
      if (!response?.ok) {
        setMessage({ appearance: 'error', text: response?.error ?? 'Something went wrong. Try again.' });
        return;
      }
      if (success) setMessage({ appearance: 'success', text: success(response) });
      setLink('');
      await load();
      onChanged?.();
    } catch {
      setMessage({ appearance: 'error', text: 'Something went wrong. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Stack space="space.100">
      <Heading size="small">Confluence pages added by link</Heading>
      <P>
        Scans include these pages even if they never mention {projectKey}. Up to 10 pages; each person sees only pages
        they can open. A page is read directly, so a newly published page is included on the next scan.
      </P>
      {state.pages.map((page) => (
        <Inline key={page.id} space="space.100" alignBlock="center">
          <P><SiteLink href={siteLink(siteUrl, page.url)}>{page.title}</SiteLink></P>
          {state.canEdit && (
            <Button appearance="subtle" isDisabled={busy} onClick={() => run('removeLinkedPage', { pageId: page.id })}>Remove</Button>
          )}
        </Inline>
      ))}
      {state.hidden > 0 && <P>{state.hidden === 1 ? '1 added page is' : `${state.hidden} added pages are`} not visible to you.</P>}
      {state.canEdit && (
        <Inline space="space.100" alignBlock="end">
          <div style={{ minWidth: '360px', flex: '1 1 360px' }}>
            <label htmlFor="linked-page" style={{ fontSize: '12px', fontWeight: 600 }}>Confluence page link</label>
            <Textfield
              id="linked-page"
              name="linkedPage"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              placeholder="https://your-site.atlassian.net/wiki/spaces/…/pages/…"
            />
          </div>
          <Button isDisabled={busy || !link.trim()} onClick={() => run('addLinkedPage', { link }, (r) => `Added “${r.added.title}”. Scanning again to include it.`)}>
            {busy ? 'Saving…' : 'Add page'}
          </Button>
        </Inline>
      )}
      {message && <SectionMessage appearance={message.appearance}><P>{message.text}</P></SectionMessage>}
    </Stack>
  );
}
