// localStorage persistence for profile, scores and settings.

const KEY = 'agos-save-v1';

const DEFAULTS = () => ({
  money: 0,
  reputation: 0,
  unlockedUpgrades: [],
  completedScenarios: [],
  bestScores: {},
  settings: { audio: true },
});

export class SaveManager {
  constructor() {
    this.data = DEFAULTS();
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = { ...DEFAULTS(), ...JSON.parse(raw) };
    } catch (e) {
      this.data = DEFAULTS();
    }
  }

  persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch (e) { /* storage unavailable — play without saving */ }
  }

  recordResult(scenarioId, score, won, money, reputation) {
    this.data.money = money;
    this.data.reputation = reputation;
    if (won && !this.data.completedScenarios.includes(scenarioId)) {
      this.data.completedScenarios.push(scenarioId);
    }
    if (!this.data.bestScores[scenarioId] || score > this.data.bestScores[scenarioId]) {
      this.data.bestScores[scenarioId] = score;
    }
    this.persist();
  }

  unlockTech(id) {
    if (!this.data.unlockedUpgrades.includes(id)) {
      this.data.unlockedUpgrades.push(id);
      this.persist();
    }
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.persist();
  }
}
