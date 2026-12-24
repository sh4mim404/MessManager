      "use strict";
      /* ---------- প্রোফাইল ও বিবরণী ---------- */
      function statementText(p) {
        var m = p.member;
        var status = m.balance < 0 ? "দিতে হবে: " + taka(-m.balance)
          : m.balance > 0 ? "ফেরত পাবেন: " + taka(m.balance) : "হিসাব মিলেছে";
        var lines = [
          "*🍛 মেসের হিসাব বিবরণী*",
          "আসসালামু আলাইকুম " + m.name + ", " + monthLabel(p.month) + " মাসের হিসাব:",
          "মোট মিল: " + num(m.meals),
          "মিল রেট: " + taka(p.mealRate),
          "মিল খরচ: " + taka(m.mealCost),
          "ভাড়া-বিলের সমান ভাগ: " + taka(m.fixedShare),
          "মোট খরচ: " + taka(m.mealCost + m.fixedShare),
          "মোট জমা: " + taka(m.deposit) + " (নগদ " + taka(m.depositCash) + " + নিজের খরচ থেকে " + taka(m.expensePaid) + ")",
          "*" + status + "*"
        ];
        if (S.preparerName) lines.push("হিসাব প্রস্তুতকারী: " + S.preparerName);
        lines.push("", CREDIT + " (" + CREDIT_URL + ")");
        return lines.join("\n");
      }

      function profileHtml() {
        var p = profileData(S.profileId, S.month);
        if (!p.member) {
          return '<section class="card welcome"><p>এই সদস্যকে পাওয়া যায়নি।</p>' +
            '<button class="btn" data-mm-action="closeProfile">ফিরে যান</button></section>';
        }
        var m = p.member;
        var summary = [
          ["মোট মিল", num(m.meals) + "টি"], ["মিল রেট", taka(p.mealRate)],
          ["মিল খরচ", taka(m.mealCost)], ["ভাড়া-বিলের ভাগ", taka(m.fixedShare)],
          ["মোট খরচ", taka(m.mealCost + m.fixedShare)], ["মোট জমা", taka(m.deposit)]
        ];
        var html = '<div class="stack"><div><button class="backbtn" data-mm-action="closeProfile">‹ ফিরে যান</button></div>' +
          '<section class="hero mm-style-ei52k6"><div class="row">' + avatarHtml(m, "lg") +
          '<div class="grow"><h2 class="truncate mm-style-10dqj5n">' + esc(m.name) +
          (m.active ? "" : " (নিষ্ক্রিয়)") + "</h2>" +
          '<p class="mm-style-1i8r09i">' +
          (m.phone ? '<a href="tel:' + esc(m.phone) + '" class="mm-style-tb5nw3">' + esc(m.phone) + "</a>" : "হোয়াটসঅ্যাপ নম্বর দেওয়া নেই") +
          " · " + monthLabel(S.month) + "</p></div></div>" +
          '<div class="mm-style-d46xqr">' +
          '<p class="small mm-style-1oiclhb">' +
          (m.balance < 0 ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে") + "</p>" +
          '<p class="big mm-style-1097461">' + taka(Math.abs(m.balance)) + "</p></div>" +
          '<div class="grid3 mm-style-12mlj7z">' + summary.map(function (x) {
            return '<div class="cell"><div class="l">' + x[0] + '</div><div class="v">' + x[1] + "</div></div>";
          }).join("") + "</div>";
        if (S.preparerName) {
          html += '<p class="center mm-style-uwr2lk">হিসাব প্রস্তুতকারী: <strong>' +
            esc(S.preparerName) + "</strong></p>";
        }
        html += '<div class="row mm-style-ph3q3u">' +
          '<label class="pillbtn" role="button" tabindex="0">' + (m.photo ? "📷 ছবি বদলান" : "📷 ছবি যোগ করুন") +
          '<input aria-label="' + esc(m.name) + '-এর ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickProfilePhoto" /></label>' +
          (m.photo ? '<button class="pillbtn" data-mm-action="removeProfilePhoto">ছবি মুছুন</button>' : "") +
          "</div></section>";

        html += '<section class="card stack mm-style-1web8hx"><h3 class="sec">📤 বিবরণী পাঠান</h3>' +
          '<div><label class="f" for="preparer-name">হিসাব প্রস্তুতকারীর নাম</label>' +
          '<div class="row"><input id="preparer-name" class="input grow" value="' + esc(S.preparerName) +
          '" placeholder="যেমন: শাহিদ" list="member-names" data-mm-action="setPreparer" />' +
          '<datalist id="member-names">' + S.members.map(function (x) {
            return '<option value="' + esc(x.name) + '"></option>';
          }).join("") + "</datalist>" +
          '<button type="button" class="btn" data-mm-action="savePreparer">সংরক্ষণ</button></div>' +
          '<p class="small dim mm-style-19c1miy">এই নাম বিবরণীর ছবি ও হোয়াটসঅ্যাপ বার্তায় উল্লেখ থাকবে।</p></div>' +
          '<button class="btn mm-style-akjizx" data-mm-action="sendWhatsAppStatement">হোয়াটসঅ্যাপে হিসাব বিবরণী পাঠান</button>' +
          '<details class="box"><summary>📝 লিখিত বিবরণী দেখুন</summary><pre>' +
          esc(statementText(p).replace(/\*/g, "")) + "</pre>" +
          '<button type="button" class="btn-ghost" data-mm-action="copyWrittenStatement">লিখিত হিসাব কপি করুন</button></details>' +
          '<details class="box"><summary>🖼️ বিবরণীর ছবি দেখুন</summary>' +
          '<img id="statement-img" alt="' + esc(m.name) + "-এর " + monthLabel(S.month) + ' মাসের হিসাব বিবরণীর ছবি" />' +
          '<p class="small dim">নামানো ছবি খুঁজে না পেলে এই ছবিটার স্ক্রিনশট নিয়ে হোয়াটসঅ্যাপ কথোপকথনে অ্যাটাচ করে পাঠাতে পারবেন।</p></details>' +
          '<button class="btn-ghost mm-style-akjizx" data-mm-action="downloadStatementImage">⬇️ ছবি নামান</button>' +
          '<p class="small dim mm-style-1097461">বাটনে চাপ দিলে বিবরণীর ছবি শেয়ার হবে এবং লিখিত হিসাব কপি হবে — শেয়ার মেনু থেকে হোয়াটসঅ্যাপ বেছে সদস্যের চ্যাটে ছবি পাঠিয়ে, কপি করা লিখিত হিসাবটা পেস্ট করে দিন।</p></section>';

        html += '<section class="stack-sm"><h3 class="sec">📅 মাস অনুযায়ী বিবরণী</h3><ul class="plain stack-sm">' +
          p.months.map(function (x) {
            return '<li><button class="card monthrow' + (x.month === S.month ? " current" : "") +
              '" aria-label="' + monthLabel(x.month) + ' মাসের বিবরণী দেখুন"' +
              (x.month === S.month ? ' aria-current="true"' : "") +
              ' data-mm-action="setProfileMonth" data-mm-month="' + esc(x.month) + '">' +
              '<span class="row mm-style-1tc0076"><strong>' + monthLabel(x.month) +
              (x.month === S.month ? " (দেখছেন)" : "") + '</strong><strong class="' +
              (x.balance < 0 ? "neg" : "pos") + '">' + taka(x.balance) + "</strong></span>" +
              '<span class="small dim mm-style-14761o2">মিল ' + num(x.meals) +
              "টি · জমা " + taka(x.deposit) + " · নিজের খরচ " + taka(x.expensePaid) +
              " · মিল খরচ " + taka(x.mealCost) +
              (x.fixedShare > 0 ? " · ভাড়া-বিলের ভাগ " + taka(x.fixedShare) : "") + "</span></button></li>";
          }).join("") + "</ul></section>";

        var depositRows = p.deposits.map(function (d) {
          return { date: d.date, label: d.note || "নগদ জমা", amount: d.amount };
        }).concat(p.expensesPaid.map(function (e) {
          return { date: e.date, label: "নিজের খরচ থেকে জমা · " + e.title, amount: e.amount };
        })).sort(function (a, b) { return b.date.localeCompare(a.date); });
        html += '<section class="stack-sm"><h3 class="sec">💰 ' + monthLabel(S.month) + " — জমার বিবরণ</h3>" +
          (depositRows.length === 0 ? emptyHtml("এ মাসে কোনো জমা ওঠেনি।")
            : '<ul class="plain stack-sm">' + depositRows.map(function (d) {
              return '<li class="card row mm-style-10cj5h7"><div class="grow">' +
                '<p class="truncate mm-style-1v5hl5j">' + esc(d.label) + "</p>" +
                '<p class="small dim mm-style-1097461">' + dateLabel(d.date) + "</p></div>" +
                '<p class="bold pos mm-style-1097461">' + taka(d.amount) + "</p></li>";
            }).join("") + "</ul>") + "</section>";

        html += '<section class="stack-sm"><h3 class="sec">🛒 ' + monthLabel(S.month) + " — নিজে করা খরচ</h3>" +
          (p.expensesPaid.length === 0 ? emptyHtml("এ মাসে নিজের পকেট থেকে কোনো খরচ করেননি।")
            : '<ul class="plain stack-sm">' + p.expensesPaid.map(function (e) {
              return '<li class="card row mm-style-10cj5h7"><div class="grow">' +
                '<p class="truncate mm-style-1v5hl5j">' + esc(e.title) + "</p>" +
                '<p class="small dim mm-style-1097461">' + dateLabel(e.date) + " · " + esc(e.category) + "</p></div>" +
                '<p class="bold mm-style-1097461">' + taka(e.amount) + "</p></li>";
            }).join("") + "</ul>") + "</section>";

        if (p.dailyMeals.length > 0) {
          html += '<section class="stack-sm"><h3 class="sec">🍛 ' + monthLabel(S.month) + " — দিন অনুযায়ী মিল</h3>" +
            '<ul class="chips">' + p.dailyMeals.map(function (d) {
              return "<li>" + dateLabel(d.date) + ": " + num(d.count) + "</li>";
            }).join("") + "</ul></section>";
        }
                html += "</div>";
        return html;
      }
      function setProfileMonth(month) { if(!cloudRequirePermission("settings_manage"))return; S.month = month; ui.mealDate = null; render(); }
      function setPreparer(v) { S.preparerName = v.trim(); preparedStatement = null; render(); }
      function savePreparer() {
        if(!cloudRequirePermission("settings_manage"))return;
        S.preparerName = $("preparer-name").value.trim();
        preparedStatement = null;
        showToast("প্রস্তুতকারীর নাম বসানো হয়েছে ✓");
        render();
      }
      function copyText(text) {
        function fallback() {
          try {
            var ta = document.createElement("textarea");
            ta.value = text;
            ta.className = "mm-clipboard-helper";
            document.body.appendChild(ta);
            ta.select();
            document.execCommand("copy");
            ta.remove();
          } catch (e) { /* কপি না হলেও শেয়ার চলবে */ }
        }
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(fallback);
          } else fallback();
        } catch (e) { fallback(); }
      }
      function copyWrittenStatement() {
        copyText(statementText(profileData(S.profileId, S.month)));
        showToast("লিখিত হিসাব কপি হয়েছে ✓");
      }

      function makeStatementImage(p) {
        return new Promise(function (resolve, reject) {
          var m = p.member;
          function draw(photo) {
            var W = 1080, H = 1980;
            var canvas = document.createElement("canvas");
            canvas.width = W; canvas.height = H;
            var ctx = canvas.getContext("2d");
            if (!ctx) { reject(new Error("ছবি বানানো যায়নি")); return; }
            function font(size, weight) {
              return (weight || 400) + " " + size + 'px "Noto Sans Bengali", system-ui, sans-serif';
            }
            function roundRect(x, y, w, h, r) {
              ctx.beginPath();
              ctx.moveTo(x + r, y);
              ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
              ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
              ctx.closePath();
            }
            ctx.fillStyle = "#f4f8f6"; ctx.fillRect(0, 0, W, H);
            ctx.fillStyle = "#ffffff"; roundRect(48, 48, W - 96, H - 96, 48); ctx.fill();
            ctx.strokeStyle = "#dce9e2"; ctx.lineWidth = 3; roundRect(48, 48, W - 96, H - 96, 48); ctx.stroke();
            ctx.fillStyle = "#075e50"; roundRect(48, 48, W - 96, 430, 48); ctx.fill();
            ctx.fillRect(48, 410, W - 96, 68);
            ctx.textAlign = "center"; ctx.fillStyle = "#ffffff";
            ctx.font = font(52, 700); ctx.fillText("🍛 মেস ম্যানেজার", W / 2, 140);
            var pcx = W / 2, pcy = 252, pr = 72;
            ctx.save();
            ctx.beginPath(); ctx.arc(pcx, pcy, pr, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
            if (photo) {
              var side = Math.min(photo.naturalWidth, photo.naturalHeight);
              ctx.drawImage(photo, (photo.naturalWidth - side) / 2, (photo.naturalHeight - side) / 2,
                side, side, pcx - pr, pcy - pr, pr * 2, pr * 2);
            } else {
              ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(pcx - pr, pcy - pr, pr * 2, pr * 2);
              ctx.fillStyle = "#ffffff"; ctx.font = font(76, 700);
              ctx.fillText(m.name.slice(0, 1), pcx, pcy + 27);
            }
            ctx.restore();
            ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(pcx, pcy, pr, 0, Math.PI * 2); ctx.stroke();
            ctx.fillStyle = "#ffffff";
            ctx.font = font(64, 700); ctx.fillText(m.name, W / 2, 392);
            ctx.font = font(44, 500); ctx.globalAlpha = 0.85;
            ctx.fillText(monthLabel(p.month) + " মাসের বিবরণী", W / 2, 450);
            ctx.globalAlpha = 1;
            var rows = [
              ["মোট মিল", num(m.meals) + "টি"],
              ["মিল রেট (প্রতি মিল)", taka(p.mealRate)],
              ["মিল খরচ", taka(m.mealCost)],
              ["ভাড়া-বিলের সমান ভাগ", taka(m.fixedShare)],
              ["মোট খরচ", taka(m.mealCost + m.fixedShare)],
              ["নগদ জমা", taka(m.depositCash)],
              ["নিজের খরচ থেকে জমা", taka(m.expensePaid)],
              ["মোট জমা", taka(m.deposit)]
            ];
            var y = 600;
            rows.forEach(function (row) {
              ctx.textAlign = "left"; ctx.fillStyle = "#64748b"; ctx.font = font(46, 500);
              ctx.fillText(row[0], 120, y);
              ctx.textAlign = "right"; ctx.fillStyle = "#142b23"; ctx.font = font(46, 700);
              ctx.fillText(row[1], W - 120, y);
              ctx.strokeStyle = "#dce9e2"; ctx.lineWidth = 2;
              ctx.beginPath(); ctx.moveTo(120, y + 34); ctx.lineTo(W - 120, y + 34); ctx.stroke();
              y += 104;
            });
            var negative = m.balance < 0;
            ctx.fillStyle = negative ? "#fef2f2" : "#f0fdf4";
            roundRect(96, y + 6, W - 192, 190, 36); ctx.fill();
            ctx.textAlign = "center";
            ctx.fillStyle = "#64748b"; ctx.font = font(44, 600);
            ctx.fillText(negative ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে", W / 2, y + 78);
            ctx.fillStyle = negative ? "#d94b61" : "#0e956c"; ctx.font = font(84, 700);
            ctx.fillText(taka(Math.abs(m.balance)), W / 2, y + 168);
            if (S.preparerName) {
              ctx.fillStyle = "#075e50"; ctx.font = font(44, 700);
              ctx.fillText("হিসাব প্রস্তুতকারী: " + S.preparerName, W / 2, H - 265);
            }
            ctx.fillStyle = "#94a3b8"; ctx.font = font(36, 400);
            ctx.fillText("ব্যালেন্স = জমা − মিল খরচ − ভাড়া-বিলের সমান ভাগ", W / 2, H - 195);
            ctx.fillStyle = "#075e50"; ctx.font = font(42, 700);
            ctx.fillText(CREDIT, W / 2, H - 115);
            canvas.toBlob(function (b) {
              if (b) resolve(b); else reject(new Error("ছবি বানানো যায়নি"));
            }, "image/png");
          }
          function start() {
            if (!m.photo) { draw(null); return; }
            var img = new Image();
            img.onload = function () { draw(img); };
            img.onerror = function () { draw(null); };
            img.src = m.photo;
          }
          if (document.fonts && document.fonts.ready) document.fonts.ready.then(start, start);
          else start();
        });
      }
      function statementKey(p) {
        var m = p.member;
        return [S.profileId, S.month, m.balance, m.meals, m.deposit, m.fixedShare,
          m.photo ? m.photo.length : 0, S.preparerName].join("|");
      }
      function prepareStatement() {
        var p = profileData(S.profileId, S.month);
        if (!p.member) return;
        var key = statementKey(p);
        if (preparedStatement && preparedStatement.key === key) {
          var img0 = $("statement-img");
          if (img0) img0.src = preparedStatement.url;
          return;
        }
        makeStatementImage(p).then(function (blob) {
          var file = new File([blob], "mess-hisab-" + S.month + ".png", { type: "image/png" });
          preparedStatement = { key: key, file: file, url: URL.createObjectURL(blob) };
          var img = $("statement-img");
          if (img && S.profileId != null) img.src = preparedStatement.url;
        }).catch(function () { /* পাঠানোর সময় আবার চেষ্টা হবে */ });
      }
      function downloadBlob(blob, filename) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement("a");
        a.href = url; a.download = filename;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      }
      function downloadStatementImage() {
        var p = profileData(S.profileId, S.month);
        makeStatementImage(p).then(function (blob) {
          downloadBlob(blob, "mess-hisab-" + S.month + ".png");
          showToast("বিবরণীর ছবি নামানো হয়েছে ✓");
        }).catch(function () { showToast("ছবি বানানো যায়নি"); });
      }
      function sendWhatsAppStatement() {
        var p = profileData(S.profileId, S.month);
        var text = statementText(p);
        copyText(text);
        var filename = "mess-hisab-" + S.month + ".png";

        function fallbackShare(file) {
          if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
            navigator.share({ title: "মেসের হিসাব বিবরণী", text: text, files: [file] }).then(function () {
              showToast("শেয়ার মেনু খুলেছে — হোয়াটসঅ্যাপ নির্বাচন করে পাঠিয়ে দিন ✓");
            }).catch(function (e) {
              if (e && e.name === "AbortError") {
                showToast("শেয়ার বাতিল হয়েছে — হিসাবের লেখা কপি করা আছে");
              } else {
                downloadBlob(file, filename);
                showToast("এখানে সরাসরি শেয়ার সুবিধা নেই — ছবি নামানো হয়েছে, লেখা কপি করা আছে");
              }
            });
            return;
          }
          downloadBlob(file, filename);
          showToast("সরাসরি শেয়ার সুবিধা নেই — ছবি নামানো হয়েছে, লেখা কপি করা আছে");
        }

        function shareFile(file) {
          // Android Capacitor build: write the PNG into app cache, then invoke
          // the native Android Sharesheet with both the image URI and caption.
          if (window.MessNativeShare && window.Capacitor && window.Capacitor.isNativePlatform()) {
            window.MessNativeShare.shareStatement(file, filename, text).then(function () {
              showToast("Android শেয়ার মেনু খুলেছে — হোয়াটসঅ্যাপ নির্বাচন করে পাঠিয়ে দিন ✓");
            }).catch(function (e) {
              console.error("Native share failed:", e);
              fallbackShare(file);
            });
            return;
          }
          fallbackShare(file);
        }

        if (preparedStatement && preparedStatement.key === statementKey(p)) {
          shareFile(preparedStatement.file);
          return;
        }
        makeStatementImage(p).then(function (blob) {
          shareFile(new File([blob], filename, { type: "image/png" }));
        }).catch(function () {
          showToast("লিখিত হিসাব কপি হয়েছে — ছবি তৈরি করা যায়নি, নিচের বিবরণী থেকে স্ক্রিনশট নিন");
        });
      }


