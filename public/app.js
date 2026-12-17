(() => {
  const $ = (id) => document.getElementById(id);
  const T = window.T, LANG = window.LANG;
  const screens = ["home", "waiting", "chat", "end", "banned"];
  const AI_OFFER_DELAY_MS = 6000;
  let ws, endsAt = 0, tick, typingTimer, lastTyping = 0, inRoom = false, wantFind = false;
  let aiAvailable = false, isAi = false, offerTimer;

  // Textes dans la langue du navigateur
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.innerHTML = T[el.dataset.i18n]; });
  $("input").placeholder = T.placeholder;

  function show(name) {
    for (const s of screens) $(s).classList.toggle("active", s === name);
  }
  function toast(text) {
    const t = $("toast");
    t.textContent = text; t.classList.add("on");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("on"), 2500);
  }
  function add(cls, text) {
    const li = document.createElement("li");
    li.className = cls; li.textContent = text;
    $("messages").appendChild(li);
    $("messages").scrollTop = $("messages").scrollHeight;
  }

  function connect() {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    ws = new WebSocket(`${proto}://${location.host}/ws`);
    ws.onopen = () => { if (wantFind) send({ type: "find" }); };
    ws.onmessage = (e) => handle(JSON.parse(e.data));
    ws.onclose = () => {
      if (inRoom) finish("lost");
      setTimeout(connect, 1500);
    };
  }
  function send(obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ ...obj, lang: LANG })); }

  function handle(m) {
    switch (m.type) {
      case "hello": case "online":
        $("stats").textContent = `${T.online(m.online)} · ${T.today(m.today)}`;
        if (typeof m.ai === "boolean") aiAvailable = m.ai;
        break;
      case "waiting":
        if (typeof m.ai === "boolean") aiAvailable = m.ai;
        show("waiting"); scheduleOffer(); break;
      case "banned": wantFind = false; show("banned"); break;
      case "start": start(m); break;
      case "msg": $("typing").classList.remove("on"); add("them", m.text); break;
      case "sent": add("me", m.text); break;
      case "refused": toast(T.refused[m.reason] || m.reason); break;
      case "typing":
        $("typing").classList.add("on");
        clearTimeout(typingTimer); typingTimer = setTimeout(() => $("typing").classList.remove("on"), isAi ? 15000 : 2500);
        break;
      case "ai_tired": $("typing").classList.remove("on"); add("info", T.ai_tired); break;
      case "ai_unavailable": aiAvailable = false; $("ai-offer").hidden = true; break;
      case "end": finish(m.reason); break;
    }
  }

  function scheduleOffer() {
    clearTimeout(offerTimer);
    $("ai-offer").hidden = true;
    offerTimer = setTimeout(() => { if (aiAvailable && !inRoom) $("ai-offer").hidden = false; }, AI_OFFER_DELAY_MS);
  }

  function start(m) {
    wantFind = false; inRoom = true; isAi = Boolean(m.ai);
    clearTimeout(offerTimer); $("ai-offer").hidden = true;
    const offset = Date.now() - m.now; endsAt = m.endsAt + offset;
    $("question").textContent = m.question;
    $("messages").innerHTML = "";
    $("ai-badge").hidden = !isAi;
    $("typing").textContent = isAi ? T.typing_ai : T.typing_human;
    $("btn-report").hidden = isAi;
    add("info", isAi ? T.start_ai : T.start_human);
    show("chat");
    $("input").value = ""; $("input").focus();
    clearInterval(tick); tick = setInterval(updateTimer, 250); updateTimer();
    if (navigator.vibrate) navigator.vibrate(60);
  }

  function updateTimer() {
    const left = Math.max(0, endsAt - Date.now());
    const s = Math.ceil(left / 1000);
    $("time").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    $("ring").style.strokeDashoffset = String(119.4 * (1 - left / 180000));
    $("timer").classList.toggle("urgent", s <= 20);
    if (left <= 0) clearInterval(tick);
  }

  function finish(reason) {
    if (!inRoom) return;
    inRoom = false; clearInterval(tick);
    const [title, text] = T.end[reason] || T.end.time;
    $("end-title").textContent = title; $("end-text").textContent = text;
    show("end");
  }

  function find() { wantFind = true; send({ type: "find" }); show("waiting"); scheduleOffer(); }

  $("age").addEventListener("change", (e) => { $("btn-find").disabled = !e.target.checked; });
  $("btn-find").onclick = find;
  $("btn-again").onclick = find;
  $("btn-ai").onclick = () => { wantFind = false; send({ type: "ai" }); };
  $("btn-cancel").onclick = () => { wantFind = false; clearTimeout(offerTimer); send({ type: "cancel" }); show("home"); };
  $("btn-leave").onclick = () => send({ type: "leave" });
  $("btn-report").onclick = () => {
    if (confirm(T.confirm_report)) send({ type: "report" });
  };
  $("form").onsubmit = (e) => {
    e.preventDefault();
    const text = $("input").value.trim();
    if (!text) return;
    send({ type: "msg", text });
    $("input").value = "";
  };
  $("input").addEventListener("input", () => {
    if (!isAi && Date.now() - lastTyping > 1500) { lastTyping = Date.now(); send({ type: "typing" }); }
  });

  // Aperçu des écrans pour les captures : /?demo=chat, /?demo=ai, /?demo=end
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo === "chat" || demo === "ai") {
    const q = LANG === "fr" ? "Quelle est la chose que tu n'as jamais osé dire à tes parents ?" : "What's the one thing you never dared tell your parents?";
    start({ ai: demo === "ai", question: q, endsAt: Date.now() + 134000, now: Date.now() });
    const lines = LANG === "fr"
      ? [["them", "Ouh, direct."], ["me", "Que j'avais arrêté la fac pendant six mois"], ["them", "Six mois ?? Ils n'ont rien vu ?"]]
      : [["them", "Wow, straight in."], ["me", "That I quit college for six months"], ["them", "Six months?? They never noticed?"]];
    lines.forEach(([c, t]) => add(c, t));
    $("typing").classList.add("on");
    return;
  }
  if (demo === "end") { inRoom = true; finish("time"); return; }
  if (demo === "wait") { show("waiting"); $("ai-offer").hidden = false; return; }

  connect();
})();
