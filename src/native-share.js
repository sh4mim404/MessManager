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

window.MessNativeShare = { shareStatement, saveBackup, saveBackupToDevice };

async function saveBackup(blob, filename) { const data = await blobToBase64(blob); const saved = await Filesystem.writeFile({path: filename, data, directory: Directory.Cache, recursive: true}); return Share.share({title: "মেস ম্যানেজার ব্যাকআপ", text: "এই JSON ফাইলটি নিরাপদ স্থানে সংরক্ষণ করুন।", files: [saved.uri], dialogTitle: "ব্যাকআপ সংরক্ষণ বা শেয়ার করুন"}); }

async function saveBackupToDevice(blob, filename) {
 const data = await blobToBase64(blob);
 return Filesystem.writeFile({path: "Mess Manager/" + filename, data, directory: Directory.Documents, recursive: true});
}
