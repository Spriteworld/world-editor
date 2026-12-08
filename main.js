import { createApp } from 'vue';
import App from './App.vue';
import './app.css';
import { assetsReady } from './assets.js';

assetsReady().then(() => {
  createApp(App).mount('#app');
});
