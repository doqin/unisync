import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import 'bootstrap/dist/css/bootstrap.min.css';
import '@fontsource-variable/nunito/wght.css';
import './styles/theme.css';
import './styles/dark.css';
import App from './App.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { MessagesProvider } from './context/MessagesContext.jsx';
import { PomodoroProvider } from './context/PomodoroContext.jsx';
import { ThemeProvider } from './context/ThemeContext.jsx';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <ThemeProvider>
        <AuthProvider>
          <MessagesProvider>
            <PomodoroProvider>
              <App />
            </PomodoroProvider>
          </MessagesProvider>
        </AuthProvider>
      </ThemeProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
