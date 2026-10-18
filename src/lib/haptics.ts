/**
 * A light tap of feedback for an action. Android vibrates through the Vibration API.
 * iPhones don't have that API, but Safari (iOS 18 and later) gives a haptic tick when
 * a switch-style checkbox is toggled, so we toggle a hidden one. Both only work from a
 * tap, so call this straight from a click handler.
 */
export function haptic(pattern: number | number[] = 12) {
  if (typeof navigator === "undefined") return;
  try {
    if (typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
      return;
    }
    const label = document.createElement("label");
    label.ariaHidden = "true";
    label.style.display = "none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch {
    /* no haptics on this device */
  }
}
