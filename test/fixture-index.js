// Fixture mirroring a real 0.2.2-rc.5 remote index: a style, boot globals, the
// module queue, preloads, the bootstrap script, the remote Web entry, and the
// readiness settle tail that must never reach the Desktop shell.
export const html = `<!doctype html>
<html lang="en"><head>
<style>:root{color-scheme:light}</style>
<script>globalThis["__DSH_CONTACT_CONFIG__"] = {"contactFormUrl":"x"}</script>
<script>globalThis["__DSH_SHORTCUTS_CONFIG__"] = {"stopSequenceMs":500}</script>
<script>(()=>{
window.__ModuleLoader__={ mode:"queue", pendingQueue }
})()</script>
<link rel="preload" href="plugins/??@deepseek-ai/dsh-api-gateway/client.js&amp;rev=abc">
<script src="plugins/??@deepseek-ai/dsh-client-modules/client.js&amp;rev=abc"></script>
<script>globalThis["__DSH_BOOT__"] = {"rev":"r1","release":{"version":"0.2.2-rc.5","commit":"3f85d88"},"batches":[]}</script>
<script>globalThis["__DSH_REMOTE_ACCESS__"] = {"type":"baseline","owner":true}</script>
<link rel="manifest" href="./manifest.webmanifest">
<script type="module" crossorigin src="./assets/index-Ciz7DZxv.js"></script>
<link rel="modulepreload" crossorigin href="./assets/vendor-BUMdD3V7.js">
<link rel="stylesheet" crossorigin href="./assets/index-CSAdOBx6.css">
</head><body>
<div id="root"></div>
<script>(() => { const preference = "system" })()</script>
<script>(globalThis.__DSH_BOOT_READY__ ??= Promise.withResolvers()).resolve()</script>
</body></html>`
