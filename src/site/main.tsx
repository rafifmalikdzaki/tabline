import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ProductSite } from './ProductSite';
import '../styles/global.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ProductSite />
  </StrictMode>
);
