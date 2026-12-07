<!-- MockRepos portfolio-optimizer: copied from correlation-matrix, which was copied from sigma-moves unchanged.
     The reduced shell. ui-service wraps /free/* in PublicShell
     (FreeNav, FreeHeader with the dataset picker, FreeRequestBand,
     FreeFooter, Google Fonts). Here only the theme tokens, local IBM Plex
     fonts (@fontsource, served from node_modules) and the content column
     remain: no nav, no footer links, no analytics, no external requests. -->
<script lang="ts">
  import "@fontsource/ibm-plex-sans/400.css";
  import "@fontsource/ibm-plex-sans/500.css";
  import "@fontsource/ibm-plex-sans/600.css";
  import "@fontsource/ibm-plex-sans/700.css";
  import "@fontsource/ibm-plex-mono/400.css";
  import "@fontsource/ibm-plex-mono/500.css";
  import "$lib/styles/ft-theme.css";
</script>

<div class="ft-free">
  <main class="container content">
    <slot />
  </main>
</div>

<style>
  :global(body) {
    margin: 0;
    background: #f5f6f8;
  }

  .ft-free {
    min-height: 100vh;
    font-family: var(--sans);
    color: var(--ink);
    background: var(--bg);
  }

  /* PublicShell's shared rules (ui-service src/components/free/). */
  .ft-free :global(.container) {
    box-sizing: border-box;
    max-width: 1200px;
    margin: 0 auto;
    padding-left: clamp(16px, 4vw, 40px);
    padding-right: clamp(16px, 4vw, 40px);
  }

  .content {
    padding-top: 40px;
    padding-bottom: 64px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
</style>
