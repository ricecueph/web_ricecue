import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import AuthWrapper from './components/AuthWrapper';
import { BrowserRouter } from 'react-router-dom';
import './index.css';

import { db } from './firebaseauth/myfirebase';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      {/* Pass the db instance as a prop */}
      <AuthWrapper db={db} />
    </BrowserRouter>
  </StrictMode>
);