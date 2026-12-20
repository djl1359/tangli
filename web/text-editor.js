"use strict";

(function () {
  const form = document.getElementById("text-form");
  const label = document.getElementById("text-label");
  const input = document.getElementById("text-value");
  const cancel = document.getElementById("text-cancel");
  const api = window.textEditor;
  if (!form || !input || !api) return;

  api.onInit((data) => {
    label.textContent = String(data && data.title || "输入内容");
    input.maxLength = Math.max(1, Number(data && data.maxLength) || 120);
    input.value = String(data && data.value || "");
    input.focus();
    input.select();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    api.submit(input.value);
  });
  cancel.addEventListener("click", () => api.cancel());
})();
