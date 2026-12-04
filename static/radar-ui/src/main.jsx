import React from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import '@atlaskit/css-reset';
import App from './App.jsx';

// Follow Jira's light or dark theme with the Atlassian design tokens.
view.theme.enable().catch(() => {});

createRoot(document.getElementById('root')).render(<App />);
