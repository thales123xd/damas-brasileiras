/* Worker da IA — carrega o motor e a busca sem travar a interface. */
importScripts('engine.js', 'ai.js');

self.onmessage = function (event) {
  const data = event.data || {};
  try {
    const result = DamasAI.search(data.board, data.turn, data.level, data.options || {});
    self.postMessage({ id: data.id, ok: true, result: result });
  } catch (err) {
    self.postMessage({ id: data.id, ok: false, error: String((err && err.message) || err) });
  }
};
