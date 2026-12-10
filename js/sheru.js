/**
 * SHERU (Smart Health and EV Resource Utility) — AI Assistant UI Controller
 */
window.SheruWidget = (function () {
  const SESSION_STORAGE_KEY = "sheru_session_id";
  const SUGGESTED_QUESTIONS = [
    "What is my current battery health?",
    "Is my battery temperature normal?",
    "How can I improve battery life?",
    "What is my current battery charging status?",
    "Why is my battery voltage decreasing?",
    "Analyze my battery performance.",
    "Give me battery maintenance recommendations."
  ];

  let sessionId = loadOrCreateSessionId();
  let isOpen = false;
  let isSending = false;
  let messages = [];
  let cachedBatteries = [];

  function loadOrCreateSessionId() {
    try {
      const existing = window.localStorage.getItem(SESSION_STORAGE_KEY);
      if (existing && /^[a-zA-Z0-9_-]{3,100}$/.test(existing)) {
        return existing;
      }
      const generated = "sheru_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
      window.localStorage.setItem(SESSION_STORAGE_KEY, generated);
      return generated;
    } catch (_e) {
      return "sheru_session_" + Date.now().toString(36);
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function renderSafeMarkdown(rawText) {
    const escaped = escapeHtml(rawText);
    const lines = escaped.split(/\r?\n/);
    let html = "";
    let inList = false;

    lines.forEach((line) => {
      const trimmed = line.trim();
      const bulletMatch = trimmed.match(/^[-*•]\s+(.*)$/);
      if (bulletMatch) {
        if (!inList) {
          html += '<ul class="sheru-md-list">';
          inList = true;
        }
        html += `<li>${formatInlineMarkdown(bulletMatch[1])}</li>`;
      } else {
        if (inList) {
          html += "</ul>";
          inList = false;
        }
        if (trimmed.length === 0) {
          html += '<div class="sheru-md-gap"></div>';
        } else {
          html += `<p>${formatInlineMarkdown(trimmed)}</p>`;
        }
      }
    });
    if (inList) html += "</ul>";
    return html;
  }

  function formatInlineMarkdown(text) {
    return text
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/`([^`]+)`/g, "<code>$1</code>");
  }

  function formatTimestamp(isoOrDate) {
    const d = isoOrDate ? new Date(isoOrDate) : new Date();
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function renderMessages() {
    const listEl = document.getElementById("sheruMessages");
    const suggestionsEl = document.getElementById("sheruSuggestions");
    if (!listEl || !suggestionsEl) return;

    if (messages.length === 0) {
      suggestionsEl.classList.remove("hidden");
      listEl.innerHTML = `
        <div class="sheru-welcome-card">
          <div class="sheru-welcome-title">Hi, I'm <strong>SHERU</strong></div>
          <p>Your Smart Health and EV Resource Utility. I analyze real battery records saved in your database and give grounded diagnostics and maintenance tips.</p>
        </div>
      `;
      return;
    }

    suggestionsEl.classList.add("hidden");
    listEl.innerHTML = messages
      .map((m) => {
        const isUser = m.role === "user";
        const bubbleClass = isUser ? "sheru-msg-user" : m.isError ? "sheru-msg-bot sheru-msg-error" : "sheru-msg-bot";
        const bodyHtml = isUser ? `<p>${escapeHtml(m.content)}</p>` : renderSafeMarkdown(m.content);
        const sender = isUser ? "You" : "SHERU";
        return `
          <div class="sheru-msg-row ${isUser ? "from-user" : "from-bot"}">
            <div class="sheru-bubble ${bubbleClass}">
              <div class="sheru-msg-meta">
                <span>${sender}</span>
                <span>${formatTimestamp(m.created_at)}</span>
              </div>
              <div class="sheru-msg-text">${bodyHtml}</div>
            </div>
          </div>
        `;
      })
      .join("");

    listEl.scrollTop = listEl.scrollHeight;
  }

  function setTyping(visible) {
    const typingEl = document.getElementById("sheruTyping");
    const listEl = document.getElementById("sheruMessages");
    if (typingEl) typingEl.classList.toggle("hidden", !visible);
    if (visible && listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  function updateBatteries(list) {
    cachedBatteries = Array.isArray(list) ? list : [];
    const select = document.getElementById("sheruBatterySelect");
    if (!select) return;
    const prev = select.value;
    select.innerHTML = `<option value="">All Saved Batteries (${cachedBatteries.length})</option>` +
      cachedBatteries
        .map((b) => `<option value="${b.id}">${escapeHtml(b.name)} (${b.health}% SoH${b.is_demo ? " • Demo" : ""})</option>`)
        .join("");
    if (prev && cachedBatteries.some((b) => String(b.id) === String(prev))) {
      select.value = prev;
    }
  }

  function openChat(batteryId = null) {
    const win = document.getElementById("sheruChatWindow");
    const fab = document.getElementById("sheruFab");
    if (!win || !fab) return;
    isOpen = true;
    win.classList.remove("hidden");
    fab.setAttribute("aria-expanded", "true");
    if (batteryId !== null && batteryId !== undefined) {
      const sel = document.getElementById("sheruBatterySelect");
      if (sel) sel.value = String(batteryId);
    }
    const input = document.getElementById("sheruInput");
    if (input) setTimeout(() => input.focus(), 60);
    const listEl = document.getElementById("sheruMessages");
    if (listEl) listEl.scrollTop = listEl.scrollHeight;
  }

  function closeChat() {
    const win = document.getElementById("sheruChatWindow");
    const fab = document.getElementById("sheruFab");
    if (!win || !fab) return;
    isOpen = false;
    win.classList.add("hidden");
    fab.setAttribute("aria-expanded", "false");
  }

  async function loadHistory() {
    if (!window.EVApi || !window.EVApi.getApiBaseUrl()) {
      renderMessages();
      return;
    }
    try {
      const res = await window.EVApi.getSheruHistory(sessionId);
      messages = (res && res.messages) || [];
      renderMessages();
    } catch (_err) {
      renderMessages();
    }
  }

  async function sendMessage(rawText) {
    const text = (rawText || "").trim();
    if (!text || isSending) return;
    if (text.length > 1000) {
      messages.push({
        role: "assistant",
        content: "Please keep your question under 1,000 characters.",
        isError: true,
        created_at: new Date().toISOString()
      });
      renderMessages();
      return;
    }

    const input = document.getElementById("sheruInput");
    const sendBtn = document.getElementById("sheruSendBtn");
    const select = document.getElementById("sheruBatterySelect");
    const batteryId = select && select.value ? Number(select.value) : null;

    messages.push({
      role: "user",
      content: text,
      created_at: new Date().toISOString()
    });
    if (input) {
      input.value = "";
      updateCharCount();
    }
    renderMessages();

    isSending = true;
    if (sendBtn) sendBtn.disabled = true;
    if (input) input.disabled = true;
    setTyping(true);

    try {
      const res = await window.EVApi.sendChatToSheru({
        session_id: sessionId,
        message: text,
        battery_id: batteryId
      });
      messages.push({
        role: "assistant",
        content: res.reply,
        created_at: new Date().toISOString()
      });
    } catch (err) {
      messages.push({
        role: "assistant",
        content: err.message || "SHERU could not respond right now. Ensure the FastAPI backend is running.",
        isError: true,
        created_at: new Date().toISOString()
      });
    } finally {
      isSending = false;
      setTyping(false);
      if (sendBtn) sendBtn.disabled = false;
      if (input) {
        input.disabled = false;
        input.focus();
      }
      renderMessages();
    }
  }

  async function clearChat() {
    messages = [];
    renderMessages();
    if (window.EVApi && window.EVApi.getApiBaseUrl()) {
      try {
        await window.EVApi.clearSheruHistory(sessionId);
      } catch (_err) {
        // Keep local UI cleared even if offline
      }
    }
  }

  function updateCharCount() {
    const input = document.getElementById("sheruInput");
    const counter = document.getElementById("sheruCharCount");
    if (input && counter) {
      counter.textContent = `${input.value.length}/1000`;
    }
  }

  function renderSuggestions() {
    const box = document.getElementById("sheruSuggestions");
    if (!box) return;
    box.innerHTML = SUGGESTED_QUESTIONS.map(
      (q) => `<button type="button" class="sheru-chip" data-sheru-question="${escapeHtml(q)}">${escapeHtml(q)}</button>`
    ).join("");
  }

  function init() {
    renderSuggestions();
    renderMessages();

    const fab = document.getElementById("sheruFab");
    const closeBtn = document.getElementById("sheruCloseBtn");
    const clearBtn = document.getElementById("sheruClearBtn");
    const form = document.getElementById("sheruForm");
    const input = document.getElementById("sheruInput");
    const suggestions = document.getElementById("sheruSuggestions");

    if (fab) {
      fab.addEventListener("click", () => {
        if (isOpen) closeChat();
        else openChat();
      });
    }
    if (closeBtn) closeBtn.addEventListener("click", closeChat);
    if (clearBtn) clearBtn.addEventListener("click", clearChat);

    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        if (input) sendMessage(input.value);
      });
    }
    if (input) {
      input.addEventListener("input", updateCharCount);
    }
    if (suggestions) {
      suggestions.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-sheru-question]");
        if (!chip) return;
        sendMessage(chip.dataset.sheruQuestion);
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isOpen) closeChat();
    });

    loadHistory();
  }

  return {
    init,
    openChat,
    closeChat,
    updateBatteries,
    loadHistory
  };
})();
