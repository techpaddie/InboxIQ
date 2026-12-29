import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { migrateHashRoute } from './route';
import { restoreTheme } from './theme';
import './styles.css';

migrateHashRoute();
restoreTheme();
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);
