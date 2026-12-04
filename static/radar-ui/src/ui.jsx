/** Small shared pieces for the project page: text, links that open in Jira, and cards. */
import React from 'react';
import { router } from '@forge/bridge';
import { token } from '@atlaskit/tokens';

export function P({ children, subtle = false, italic = false, size = 'medium', style }) {
  return (
    <p style={{
      margin: 0,
      color: subtle ? token('color.text.subtle') : token('color.text'),
      fontStyle: italic ? 'italic' : 'normal',
      fontSize: size === 'small' ? '12px' : '14px',
      lineHeight: size === 'small' ? '16px' : '20px',
      ...style
    }}>
      {children}
    </p>
  );
}

/** A link inside the Jira site. Opens in the same tab, like Jira's own links. */
export function SiteLink({ href, children }) {
  if (!href) return <>{children}</>;
  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey) { event.preventDefault(); router.open(href); return; }
        event.preventDefault();
        router.navigate(href);
      }}
      style={{ color: token('color.link') }}
    >
      {children}
    </a>
  );
}

export function Card({ children, accent = null }) {
  return (
    <div style={{
      border: `1px solid ${token('color.border')}`,
      borderLeft: accent ? `4px solid ${accent}` : `1px solid ${token('color.border')}`,
      borderRadius: '8px',
      padding: token('space.200'),
      background: token('elevation.surface.raised'),
      boxShadow: token('elevation.shadow.raised')
    }}>
      {children}
    </div>
  );
}
