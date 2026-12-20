import { Share } from "@capacitor/share";
import { Filesystem, Directory } from "@capacitor/filesystem";

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error || new Error("Could not read image"));
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      if (comma < 0) return reject(new Error("Invalid image data"));
      resolve(result.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}

async function shareStatement(blob, filename, text) {
  const data = await blobToBase64(blob);
  const saved = await Filesystem.writeFile({
    path: filename,
    data,
    directory: Directory.Cache,
    recursive: true
  });
  return Share.share({
    title: "মেসের হিসাব বিবরণী",
    text,
    files: [saved.uri],
    dialogTitle: "হিসাব বিবরণী শেয়ার করুন"
  });
}

window.MessNativeShare = { shareStatement };
