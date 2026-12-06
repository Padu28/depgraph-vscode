import React from 'react';
import { App } from './App';
const Lazy = () => import('./Checkout');
export const Cart = () => React.createElement('div', null, String(App), String(Lazy));
