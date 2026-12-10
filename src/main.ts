import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { initAnalytics } from './lib/analytics';

initAnalytics();

export default mount(App, { target: document.getElementById('app') as HTMLElement });
