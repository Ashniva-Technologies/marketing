/**
 * Copies text. `navigator.clipboard` only exists on https and localhost, so a
 * panel opened over plain http (a LAN address, say) falls back to a hidden
 * textarea. Returns false when neither way worked.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Inside an open dialog the textarea has to live in the dialog, or its focus trap takes the selection away.
    const host = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]') ?? document.body;
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    host.appendChild(area);
    area.select();
    try {
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      area.remove();
    }
  }
}
