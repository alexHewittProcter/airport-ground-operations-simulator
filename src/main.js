// Entry point: boot the renderer, UI, audio and save systems, then hand
// control to the main menu.

import './styles.css';
import { SaveManager } from './save.js';
import { AudioManager } from './audio.js';
import { UIManager } from './ui.js';
import { Game, STATES } from './game.js';

function boot() {
  const canvas = document.getElementById('gl');
  const save = new SaveManager();
  const audio = new AudioManager();
  audio.enabled = save.data.settings.audio !== false;

  const ui = new UIManager(audio, save);

  let game;
  try {
    game = new Game(canvas, ui, audio, save);
  } catch (err) {
    document.body.innerHTML = `<div style="color:#d7e3ed;font-family:system-ui;padding:40px;text-align:center">
      <h1>WebGL unavailable</h1>
      <p>Airport Ground Operations Simulator needs WebGL to render the airport.<br/>
      Please enable hardware acceleration or try another browser.</p></div>`;
    console.error(err);
    return;
  }

  ui.bind(game);
  game.setState(STATES.MAIN_MENU);

  // Handy for automated testing / debugging in the console.
  window.__AGOS = { game, ui };
}

boot();
