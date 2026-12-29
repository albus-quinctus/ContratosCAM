/**
 * scripts/lib/issues-github.js
 *
 * Avisos como issues de GitHub desde los workflows (actions/github-script).
 */

/**
 * Comenta en la issue abierta de un aviso o, si no la hay, la crea.
 * @param {object} opciones
 * @param {object} opciones.github - Cliente de actions/github-script
 * @param {object} opciones.context - Contexto de actions/github-script
 * @param {string} opciones.etiqueta - Etiqueta de las issues de este aviso
 * @param {string} opciones.titulo - Comienzo del título, que identifica la issue; al crearla se añade la fecha
 * @param {string} opciones.cuerpo
 */
export async function avisarEnIssue({ github, context, etiqueta, titulo, cuerpo }) {
  const { owner, repo } = context.repo;
  const { data } = await github.rest.issues.listForRepo({ owner, repo, state: 'open', labels: etiqueta });
  const abierta = data.find(issue => issue.title.startsWith(titulo));
  if (abierta) {
    await github.rest.issues.createComment({ owner, repo, issue_number: abierta.number, body: cuerpo });
    return;
  }
  await github.rest.issues.create({
    owner,
    repo,
    title: `${titulo} — ${new Date().toISOString().split('T')[0]}`,
    body: cuerpo,
    labels: [etiqueta, 'automated'],
  });
}
