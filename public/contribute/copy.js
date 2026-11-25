const button = document.querySelector("#copy");
const prompt = document.querySelector("#prompt");
const feedback = document.querySelector("#feedback");
const setup = document.querySelector("#setup");

button.hidden = false;
button.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(prompt.value.trim());
    button.textContent = "Prompt copied!";
    feedback.textContent = "Setup prompt copied. Paste it into your agent.";
  } catch {
    setup.open = true;
    prompt.focus();
    prompt.select();
    feedback.textContent = "Setup prompt selected. Copy it and paste it into your agent.";
  }
});
