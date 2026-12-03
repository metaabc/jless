/* JLess 線性圖標 v1
 * 24×24、stroke 1.6、currentColor；取代 emoji，避免跨裝置渲染不一致。
 * 用法：JLessIcons.svg('todo') / JLessIcons.svg('todo', 22)
 * 不在清單內的名稱會回傳空字串，呼叫端可回退到 emoji。
 */
(function (w) {
  var P = {
    home: '<path d="M3.5 10.6 12 3.5l8.5 7.1V20a1 1 0 0 1-1 1h-4.6v-5.6h-5.8V21H4.5a1 1 0 0 1-1-1z"/>',
    grid: '<rect x="3.2" y="3.2" width="7.2" height="7.2" rx="2.2"/><rect x="13.6" y="3.2" width="7.2" height="7.2" rx="2.2"/><rect x="3.2" y="13.6" width="7.2" height="7.2" rx="2.2"/><rect x="13.6" y="13.6" width="7.2" height="7.2" rx="2.2"/>',
    plus: '<path d="M12 5.2v13.6M5.2 12h13.6"/>',
    star: '<path d="M12 3.6l2.62 5.31 5.86.85-4.24 4.13 1 5.84L12 17.97l-5.24 2.76 1-5.84L3.52 9.76l5.86-.85z"/>',
    settings: '<path d="M19.3 12.9a7.6 7.6 0 0 0 0-1.8l2-1.5-2-3.4-2.3 1a7.4 7.4 0 0 0-1.6-.9L15 3.5h-4l-.4 2.8c-.6.2-1.1.5-1.6.9l-2.3-1-2 3.4 2 1.5a7.6 7.6 0 0 0 0 1.8l-2 1.5 2 3.4 2.3-1c.5.4 1 .7 1.6.9l.4 2.8h4l.4-2.8c.6-.2 1.1-.5 1.6-.9l2.3 1 2-3.4z"/><circle cx="12" cy="12" r="3"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.6"/><path d="M15.6 15.6 20.8 20.8"/>',
    metric: '<path d="M3 20.2h18"/><path d="M4.4 16.2l4.6-5.1 3.4 2.4 5.2-6.1"/><path d="M14.2 7.4H18v3.6"/>',
    book: '<path d="M6.2 3.2h11.6V21l-2.9-1.9-2.9 1.9-2.9-1.9L6.2 21z"/><path d="M9.2 8.2h5.6M9.2 12h5.6"/>',
    ticket: '<path d="M4.2 6.2h15.6v3.6a2.2 2.2 0 0 0 0 4.4v3.6H4.2v-3.6a2.2 2.2 0 0 0 0-4.4z"/><path d="M12 8.4v1.4M12 12.6v1.4M12 16.2v1.2" stroke-dasharray="0.1 3"/>',
    card: '<rect x="2.8" y="5.2" width="18.4" height="13.6" rx="3"/><path d="M2.8 10h18.4"/><path d="M6.4 14.8h3.4"/>',
    habit: '<circle cx="12" cy="12" r="8.4"/><path d="M8.4 12.2l2.5 2.5 4.8-5"/>',
    bookmark: '<path d="M6.6 3.6h10.8a1 1 0 0 1 1 1v16l-6.4-4.2-6.4 4.2v-16a1 1 0 0 1 1-1z"/>',
    todo: '<rect x="3.4" y="3.4" width="17.2" height="17.2" rx="4.2"/><path d="M7.9 12.2l2.7 2.7 5.6-5.9"/>',
    cards: '<rect x="6.4" y="3.4" width="14.2" height="14.8" rx="3"/><path d="M3.4 7.6v8.6a3.4 3.4 0 0 0 3.4 3.4h8.6"/>',
    note: '<path d="M5.2 3.6h8.6l5 5v11.8H5.2z"/><path d="M13.8 3.6v5h5"/><path d="M8.6 13.2h6.8M8.6 16.6h4"/>',
    calc: '<rect x="4.6" y="2.8" width="14.8" height="18.4" rx="3"/><path d="M8.2 7.4h7.6"/><path d="M8.6 12h.1M12 12h.1M15.4 12h.1M8.6 16.2h.1M12 16.2h.1M15.4 16.2h.1"/>',
    leave: '<path d="M12 3.4a8.6 8.6 0 0 1 8.6 8.6H3.4A8.6 8.6 0 0 1 12 3.4z"/><path d="M12 12v6.4a2.1 2.1 0 0 0 4.2 0"/>',
    absence: '<rect x="3.4" y="5.2" width="17.2" height="15.8" rx="3"/><path d="M3.4 10h17.2M8.2 3.2v4M15.8 3.2v4"/><path d="M9.9 14.1l4.2 4.2M14.1 14.1l-4.2 4.2"/>',
    excel: '<rect x="3.2" y="3.6" width="17.6" height="16.8" rx="3"/><path d="M3.2 9.2h17.6M3.2 14.8h17.6M9.6 3.6v16.8"/>',
    timer: '<circle cx="12" cy="13.6" r="7.4"/><path d="M12 9.8v4l2.6 1.7"/><path d="M9.4 2.6h5.2"/>',
    wealth: '<path d="M12 3.2l3.6 4.4L12 20.8 8.4 7.6z"/><path d="M8.4 7.6h7.2"/><path d="M4.6 7.6h14.8L12 3.2z"/>',
    ocr: '<path d="M4 8.2V5.8A1.8 1.8 0 0 1 5.8 4h2.4M15.8 4h2.4A1.8 1.8 0 0 1 20 5.8v2.4M20 15.8v2.4a1.8 1.8 0 0 1-1.8 1.8h-2.4M8.2 20H5.8A1.8 1.8 0 0 1 4 18.2v-2.4"/><path d="M8.4 12h7.2"/>',
    album: '<rect x="3.2" y="4.6" width="17.6" height="14.8" rx="3"/><circle cx="8.6" cy="9.8" r="1.5"/><path d="M20.8 16.4l-4.8-4.6-6.2 6"/>',
    voucher: '<path d="M4.2 6.2h15.6v3.6a2.2 2.2 0 0 0 0 4.4v3.6H4.2v-3.6a2.2 2.2 0 0 0 0-4.4z"/><circle cx="9.4" cy="10.2" r="1.1"/><circle cx="14.6" cy="13.8" r="1.1"/><path d="M15 9.6l-6 4.8"/>',
    bell: '<path d="M6.4 10.2a5.6 5.6 0 0 1 11.2 0c0 3.4.9 5.2 1.9 6.2H4.5c1-1 1.9-2.8 1.9-6.2z"/><path d="M10 20a2.2 2.2 0 0 0 4 0"/>',
    wallet: '<path d="M3.6 7.4A2.4 2.4 0 0 1 6 5h12.4a1 1 0 0 1 1 1v2.4"/><rect x="3.6" y="7.4" width="16.8" height="11.2" rx="2.6"/><path d="M15.2 12.2h2.6v2.6h-2.6z"/>',
    check: '<path d="M5 12.6l4.4 4.4L19 7.4"/>',
    chevron: '<path d="M9.2 5.6 15.6 12l-6.4 6.4"/>',
    arrowLeft: '<path d="M19 12H5.4M11 5.6 4.6 12l6.4 6.4"/>',
    list: '<path d="M8.4 6.2h12M8.4 12h12M8.4 17.8h12"/><circle cx="4.2" cy="6.2" r="1.1"/><circle cx="4.2" cy="12" r="1.1"/><circle cx="4.2" cy="17.8" r="1.1"/>',
    sort: '<path d="M7 4.4v15.2M7 19.6l-3.2-3.2M7 19.6l3.2-3.2M17 19.6V4.4M17 4.4l-3.2 3.2M17 4.4l3.2 3.2"/>',
    spark: '<path d="M12 3.4l1.7 4.9 4.9 1.7-4.9 1.7L12 16.6l-1.7-4.9L5.4 10l4.9-1.7z"/><path d="M18.4 16.2l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/>'
  };
  function svg(name, size) {
    var d = P[name];
    if (!d) return '';
    var s = size || 22;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' + d + '</svg>';
  }
  w.JLessIcons = { svg: svg, has: function (n) { return !!P[n]; }, names: Object.keys(P) };
})(window);
