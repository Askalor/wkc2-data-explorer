'use strict';
// The website (GitHub Pages): one tool per page (Town Calculator, Damage Calculator; WKC2_WEB_PAGE). It runs the app's own pages (copied from ui/ when the site is
// built) and answers the app's requests from data/, exported from the game by the app (Town Calculator → Export
// Website Data). Nothing is read from a game folder here.
window.WKC2_WEB = true;
document.documentElement.classList.add('web');
(() => {
  const data = fetch('data/data.json').then(r => { if (!r.ok) throw new Error('data/data.json: ' + r.status); return r.text(); });
  const parsed = data.then(t => JSON.parse(t));
  const api = {
    app_version: async () => (await parsed).web?.app || '',
    get_config: async () => ({folder: 'web'}),
    check_folder: async () => true,
    load: async () => true,
    status: async () => ({busy: false, ready: true}),
    get_data: () => data,
    // the map screen of a town (hover map of a resident): layers exported with their picture files
    minimap: async code => (await parsed).web_maps?.[code] || [],
  };
  // given to the app only once all its scripts are loaded (it starts on 'pywebviewready', like in the app window)
  document.addEventListener('DOMContentLoaded', () => { window.pywebview = {api}; window.dispatchEvent(new Event('pywebviewready')); });
})();
