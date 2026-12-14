import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';
import './workflow-theme.css';
import './workspace.css';
import './menu.css';
import './planning.css';
import './pilot.css';
import './overview.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
