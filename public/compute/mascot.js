const eyes = document.querySelector(".stage__gaze");
const mascot = eyes.ownerSVGElement;
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

document.addEventListener("pointermove", (event) => {
  if (event.pointerType !== "mouse" || motion.matches) return;

  const bounds = mascot.getBoundingClientRect();
  const centerX = bounds.left + bounds.width / 2;
  const centerY = bounds.top + bounds.height * (93 / 220);
  const dx = event.clientX - centerX;
  const dy = event.clientY - centerY;
  const distance = Math.max(120, Math.hypot(dx, dy));
  eyes.setAttribute("transform", `translate(${7 * dx / distance} ${5 * dy / distance})`);
});

const centerEyes = () => eyes.removeAttribute("transform");
document.documentElement.addEventListener("pointerleave", centerEyes);
window.addEventListener("blur", centerEyes);
motion.addEventListener("change", centerEyes);
