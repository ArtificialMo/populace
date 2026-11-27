const button = document.querySelector("#copy");
const prompt = document.querySelector("#prompt");
const feedback = document.querySelector("#feedback");
const setup = document.querySelector("#setup");
const choices = document.querySelector(".standby-options");
const trialPrompt = prompt.value;
const ongoingPrompt = document.querySelector("#ongoing-prompt").content.textContent.trim();

choices.hidden = false;
button.hidden = false;
const updatePrompt = () => {
  prompt.value = choices.querySelector("input:checked").value === "ongoing" ? ongoingPrompt : trialPrompt;
  button.textContent = "Copy setup prompt";
  feedback.textContent = "";
};
choices.addEventListener("change", updatePrompt);
updatePrompt();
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
