// Run sequentially so each check consumes only fresh fixture outputs.
for (const test of ['phones','counts','crosscheck','recovery','volume','check']) {
  await import('./' + test + '.mjs')
}
