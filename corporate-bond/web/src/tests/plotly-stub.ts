// MockRepos, tests only (vitest.config.ts aliases plotly.js-dist here): the
// component tests run Svelte's client build in jsdom, where PlotlyChart's
// onMount would load the real Plotly, which needs a canvas jsdom lacks and
// floods the log. The page tests check markup only, as in ui-service, so
// the stub draws nothing and never settles.
export default {
  react: () => new Promise(() => {}),
  relayout: () => {},
  purge: () => {},
};
