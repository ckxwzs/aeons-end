import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import { initializeMotionPreferences } from './game/motion-timing'

initializeMotionPreferences()
createApp(App).mount('#app')
