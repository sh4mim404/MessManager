      "use strict";
      /* ---------- হিসাব (হোম) ---------- */
      function homeHtml(data) {
        if (data.members.length === 0) {
          return '<section class="card welcome"><p class="emo">🏠</p>' +
            '<h2 class="mm-style-1b4ki4c">স্বাগতম!</h2>' +
            '<p class="dim mm-style-1dffxzd">শুরু করতে প্রথমে মেসের সদস্যদের যোগ করুন। তারপর জমা, বাজার খরচ আর প্রতিদিনের মিল তুললেই মিল রেট ও ব্যালেন্স নিজে নিজে হিসাব হয়ে যাবে।</p>' +
            '<button class="btn" data-mm-action="goTab" data-mm-tab="members">সদস্য যোগ করুন</button></section>';
        }
        var html = '<div class="stack"><section class="hero">' +
          '<p class="mm-style-1aaa409">মিল রেট (প্রতি মিল)</p>' +
          '<p class="big">' + (data.totalMeals > 0 ? taka(data.mealRate) : "—") + "</p>" +
          '<p class="small mm-style-1oiclhb">' +
            (data.totalMeals > 0
              ? "মিলের খরচ " + taka(data.mealExpenseTotal) + " ÷ মোট মিল " + num(data.totalMeals)
              : "মিল ও খরচ তুললেই মিল রেট বের হবে") + "</p>";
        if (data.fixedTotal > 0) {
          html += '<p class="small mm-style-5jwv1j">🏠 ভাড়া-বিল মোট ' + taka(data.fixedTotal) +
            " · জনপ্রতি " + taka(data.fixedSharePerMember) + " (" + bn(data.splitCount) + " জনে সমান ভাগ)</p>";
        }
        html += '<div class="grid3 mm-style-12mlj7z">' +
          [["মোট জমা", taka(data.totalDeposit)], ["মোট খরচ", taka(data.totalExpense)], ["হাতে আছে", taka(data.cashInHand)]]
            .map(function (x) { return '<div class="cell"><div class="l">' + x[0] + '</div><div class="v">' + x[1] + "</div></div>"; }).join("") +
          "</div></section>";
        var quickActions=[];
        if(cloudCanViewTab("meals"))quickActions.push('<button class="btn" type="button" data-mm-action="goTab" data-mm-tab="meals">🍛 আজকের মিল</button>');
        if(cloudCanViewTab("expense"))quickActions.push('<button class="btn" type="button" data-mm-action="goTab" data-mm-tab="expense">🛒 খরচ যোগ</button>');
        if(cloudCanViewTab("deposit"))quickActions.push('<button class="btn-ghost" type="button" data-mm-action="goTab" data-mm-tab="deposit">💰 জমা যোগ</button>');
        if(cloudCanViewTab("history"))quickActions.push('<button class="btn-ghost" type="button" data-mm-action="goTab" data-mm-tab="history">🕘 ইতিহাস দেখুন</button>');
        if(quickActions.length)html += '<section class="stack-sm"><h2 class="sec">দ্রুত কাজ</h2><div class="grid2">' + quickActions.join("") + '</div></section>';
        html += '<h2 class="sec">সদস্যদের ব্যালেন্স</h2><ul class="plain stack-sm">';
        var canOpenMemberProfiles=cloudCanViewTab("members");
        data.members.forEach(function (m) {
          html += '<li class="card mm-member-summary' + (m.active ? "" : " mm-member-inactive") + '">' +
            (canOpenMemberProfiles ? '<button class="member-btn" aria-label="' + esc(m.name) + '-এর প্রোফাইল ও বিবরণী দেখুন" data-mm-action="openProfile" data-mm-id="' + Number(m.id) + '">' : '<div class="member-btn" aria-label="' + esc(m.name) + '-এর ব্যালেন্সের সারাংশ">') +
            avatarHtml(m) +
            '<span class="grow"><span class="bold truncate mm-style-16x7aca">' + esc(m.name) + (m.active ? "" : " (নিষ্ক্রিয়)") + "</span>" +
            '<span class="small dim mm-style-16x7aca">জমা ' + taka(m.deposit) +
              (m.expensePaid > 0 ? " (নিজের খরচ " + taka(m.expensePaid) + ")" : "") +
              " · মিল " + num(m.meals) + " · মিল খরচ " + taka(m.mealCost) +
              (m.fixedShare > 0 ? " · ভাড়া-বিল " + taka(m.fixedShare) : "") + "</span></span>" +
            '<span class="mm-style-1ndon24"><span class="bold ' + (m.balance < 0 ? "neg" : "pos") + ' mm-style-10m9b1r">' + taka(m.balance) + "</span>" +
            '<span class="dim mm-style-1x6m5rc">' +
              (m.balance < 0 ? "দিতে হবে" : m.balance > 0 ? "ফেরত পাবেন" : "হিসাব মিলেছে") + (canOpenMemberProfiles ? " ›" : "") + "</span></span>" +
            (canOpenMemberProfiles ? "</button></li>" : "</div></li>");
        });
        html += '</ul><p class="small dim center">ব্যালেন্স = জমা − মিল খরচ − ভাড়া-বিলের সমান ভাগ' + (canOpenMemberProfiles ? ' · সদস্যের নামে ট্যাপ করলে তার প্রোফাইল ও মাসের বিবরণী খুলবে' : '') + '</p></div>';
        return html;
      }

      /* ---------- মিল ---------- */
      function mealCountFor(data, memberId, date) {
        var row = data.meals.find(function (m) { return m.memberId === memberId && m.date === date; });
        return row ? row.count : 0;
      }
      function mealsHtml(data) {
        if (data.members.length === 0) return emptyHtml("আগে সদস্য যোগ করুন, তারপর মিল তোলা যাবে।");
        var date = ui.mealDate && ui.mealDate.indexOf(S.month) === 0 ? ui.mealDate : defaultDate();
        ui.mealDate = date;
        var active = data.members.filter(function (m) { return m.active; });
        var dayTotal = active.reduce(function (s, m) { return s + mealCountFor(data, m.id, date); }, 0);
        var html = '<div class="stack"><div class="card">' +
          '<label class="f bold" for="meal-date">কোন দিনের মিল?</label>' +
          '<input id="meal-date" type="date" class="input" value="' + date + '" min="' + S.month + '-01" max="' + S.month + '-31" data-mm-action="setMealDate" />' +
          '<p class="dim mm-style-w26i1e">' + dateLabel(date) + ' — মোট মিল: <strong class="mm-style-16uma0v">' + num(dayTotal) + "</strong></p></div>";
        html += '<ul class="plain stack-sm">';
        active.forEach(function (m) {
          var c = mealCountFor(data, m.id, date);
          var mealRow=S.meals.find(function(x){return x.memberId===m.id&&x.date===date;});
          var canMutateMeal=!mealRow||cloudCanMutateRecord(mealRow);
          var canIncreaseMeal=canMutateMeal&&cloudHasPermission(mealRow?"meals_edit":"meals_add");
          var canDecreaseMeal=canMutateMeal&&cloudHasPermission(c<=0.5?"meals_delete":"meals_edit");
          var canClearMeal=canMutateMeal&&cloudHasPermission("meals_delete");
          html += '<li class="card row mm-style-bwh60m"><div class="grow">' +
            '<p class="bold truncate mm-style-1097461">' + esc(m.name) + '</p>' +
            '<p class="small dim mm-style-1097461">এ মাসে মোট ' + num(m.meals) + " মিল</p></div>" +
            '<button class="stepbtn minus" aria-label="' + esc(m.name) + '-এর মিল কমান"' + (c <= 0 || !canDecreaseMeal ? " disabled" : "") +
              ' data-mm-action="stepMeal" data-mm-id="' + Number(m.id) + '" data-mm-step="-0.5">−</button>' +
            '<input class="meal-input" aria-label="' + esc(m.name) + '-এর মিল ম্যানুয়ালি লিখুন" type="number" inputmode="decimal" step="0.5" placeholder="০" value="' + (c || "") +
              '" data-mm-action="manualMeal" data-mm-id="' + Number(m.id) + '"' + (canIncreaseMeal||canClearMeal ? "" : " disabled") + ' />' +
            '<button class="stepbtn plus" aria-label="' + esc(m.name) + '-এর মিল বাড়ান"' + (c >= 10 || !canIncreaseMeal ? " disabled" : "") +
              ' data-mm-action="stepMeal" data-mm-id="' + Number(m.id) + '" data-mm-step="0.5">+</button></li>';
        });
        html += "</ul>";
        html += '<p class="small dim center mm-style-1097461">+ / − চাপলে আধা মিল করে বাড়বে-কমবে, অথবা মাঝের বাক্সে নিজে সংখ্যা লিখে বাইরে ট্যাপ করুন।</p>';
        if(cloudHasPermission("meals_add"))html += '<button class="btn mm-style-akjizx" data-mm-action="fillDayMeals">যাদের মিল ওঠেনি, সবার ৩ মিল বসান</button>';
        var memberOptions = active.map(function (m) { return '<option value="' + m.id + '">' + esc(m.name) + "</option>"; }).join("");
        var totalOptions = active.map(function (m) {
          return '<option value="' + m.id + '">' + esc(m.name) + " (এখন " + num(m.meals) + " মিল)</option>";
        }).join("");
        html += '<section class="card stack mm-style-1web8hx"><h2 class="sec">📅 পুরো মাসের মিল একবারে</h2>' +
          '<div><label class="f" for="bulk-member">কার জন্য</label>' +
          '<select id="bulk-member" class="input"><option value="">সব সক্রিয় সদস্য</option>' + memberOptions + "</select></div>" +
          '<div><label class="f" for="bulk-perday">প্রতিদিন কয় মিল</label>' +
          '<input id="bulk-perday" type="number" inputmode="decimal" step="0.5" class="input" value="3" placeholder="৩" /></div>' +
          '<label class="check"><input type="checkbox" id="bulk-overwrite" /> আগের বসানো মিলও বদলে দিন</label>' +
          (cloudHasPermission("meals_add") ? '<button class="btn mm-style-akjizx" data-mm-action="bulkMonthMeals">পুরো মাসে বসান</button>' : "") +
          '<p class="small dim mm-style-1097461">টিক না দিলে শুধু যেদিনগুলোতে মিল ওঠেনি সেদিনগুলোতেই বসবে।</p></section>';
        html += '<section class="card stack mm-style-1web8hx"><h2 class="sec">🧮 মাসের মোট মিল একবারে</h2>' +
          '<div><label class="f" for="total-member">সদস্য</label>' +
          '<select id="total-member" class="input">' + totalOptions + "</select></div>" +
          '<div><label class="f" for="total-meals">এ মাসে মোট কয় মিল</label>' +
          '<input id="total-meals" type="number" inputmode="decimal" step="0.5" class="input" placeholder="যেমন: ৭৫" /></div>' +
          (cloudHasPermission("meals_add")&&cloudHasPermission("meals_edit")&&cloudHasPermission("meals_delete") ? '<button class="btn mm-style-akjizx" data-mm-action="monthMealTotal">মোট মিল বসান</button>' : "") +
          '<p class="small dim mm-style-1097461">মাস শেষে হিসাব মেলাতে কাজে লাগবে — ওই সদস্যের আগের মিল বদলে এই মোটটাই বসবে।</p>';
        if (ui.bulkError) html += '<p class="err" role="alert">' + esc(ui.bulkError) + "</p>";
        html += "</section></div>";
        return html;
      }
      function setMealDate(v) { if (v) { ui.mealDate = v; render(); } }
      function setMeal(memberId, date, count) {
        var row = S.meals.find(function (m) { return m.memberId === memberId && m.date === date; });
        if(row&&!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি মিলের তথ্য পরিবর্তন বা মুছতে পারবেন");return false;}
        var neededPermission=count<=0?(row?"meals_delete":null):(row?"meals_edit":"meals_add");
        if(neededPermission&&!cloudRequirePermission(neededPermission))return false;
        var before = cloneData(row || null);
        if (count <= 0) { if (row) S.meals = S.meals.filter(function (m) { return m !== row; }); }
        else if (row) { row.count = count; row.updatedAt=new Date().toISOString(); }
        else { row = { id: S.nextId++, memberId: memberId, date: date, count: count, ownerUserId:S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null, updatedAt:new Date().toISOString() }; S.meals.push(row); }
        var after = S.meals.find(function (m) { return m.memberId === memberId && m.date === date; }) || null;
        if (JSON.stringify(before) !== JSON.stringify(after)) {
          var who = memberById(memberId);
          logHistory(after ? (before ? "সম্পাদনা" : "যোগ") : "মুছুন","মিল",before,after,(who ? who.name : "সদস্য") + " · " + date);
        }
        return true;
      }
      function stepMeal(memberId, delta) {
        var data = compute(S.month);
        var c = mealCountFor(data, memberId, ui.mealDate);
        if(setMeal(memberId, ui.mealDate, Math.min(10, Math.max(0, c + delta)))===false)return;
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function manualMeal(memberId, input) {
        var v = Number(input.value);
        if (input.value === "" || isNaN(v) || v < 0 || v > 10) { render(); return; }
        if(setMeal(memberId, ui.mealDate, v)===false)return;
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function fillDayMeals() {
        if(!cloudRequirePermission("meals_add"))return;
        var data = compute(S.month);
        data.members.filter(function (m) { return m.active; }).forEach(function (m) {
          if (mealCountFor(data, m.id, ui.mealDate) === 0) setMeal(m.id, ui.mealDate, 3);
        });
        showToast("মিল বসানো হয়েছে ✓");
        render();
      }
      function daysInMonth(month) {
        var p = month.split("-").map(Number);
        return new Date(p[0], p[1], 0).getDate();
      }
      function bulkMonthMeals() {
        if(!cloudRequirePermission("meals_add"))return;
        var v = Number($("bulk-perday").value);
        if ($("bulk-perday").value === "" || isNaN(v) || v < 0 || v > 10) {
          ui.bulkError = "প্রতিদিনের মিল ০ থেকে ১০-এর মধ্যে লিখুন"; render(); return;
        }
        ui.bulkError = "";
        var memberId = $("bulk-member").value ? Number($("bulk-member").value) : null;
        var overwrite = $("bulk-overwrite").checked;
        if(overwrite&&!cloudRequirePermission("meals_edit"))return;
        var targets = memberId != null
          ? S.members.filter(function (m) { return m.id === memberId; })
          : S.members.filter(function (m) { return m.active; });
        var days = daysInMonth(S.month);
        targets.forEach(function (m) {
          for (var d = 1; d <= days; d++) {
            var date = S.month + "-" + pad(d);
            var exists = S.meals.some(function (x) { return x.memberId === m.id && x.date === date; });
            if (exists && !overwrite) continue;
            setMeal(m.id, date, v);
          }
        });
        showToast("পুরো মাসের মিল বসানো হয়েছে ✓");
        render();
      }
      function monthMealTotal() {
        if(!cloudRequirePermission("meals_add")||!cloudRequirePermission("meals_edit")||!cloudRequirePermission("meals_delete"))return;
        var v = Number($("total-meals").value);
        var memberId = $("total-member").value ? Number($("total-member").value) : null;
        if (memberId == null) { ui.bulkError = "সদস্য বেছে নিন"; render(); return; }
        if ($("total-meals").value === "" || isNaN(v) || v < 0 || v > 310) {
          ui.bulkError = "মোট মিল সঠিকভাবে লিখুন"; render(); return;
        }
        ui.bulkError = "";
        S.meals = S.meals.filter(function (m) {
          return !(m.memberId === memberId && m.date.indexOf(S.month + "-") === 0);
        });
        if (v > 0) {
          var days = daysInMonth(S.month);
          var halfUnits = Math.round(v * 2);
          var base = Math.floor(halfUnits / days);
          var remainder = halfUnits - base * days;
          for (var d = 1; d <= days; d++) {
            var units = base;
            if (remainder > 0) { units += 1; remainder -= 1; }
            if (units > 0) setMeal(memberId, S.month + "-" + pad(d), units / 2);
          }
        }
        showToast("মাসের মোট মিল বসানো হয়েছে ✓");
        render();
      }

      /* ---------- খরচ ---------- */
      function expensesHtml(data) {
        var editing = ui.editingExpenseId != null
          ? S.expenses.find(function (e) { return e.id === ui.editingExpenseId; }) : null;
        var f = editing || { title: "", amount: "", date: defaultDate(), category: "বাজার", paidBy: null };
        var canSubmitExpense=cloudHasPermission(editing?"expenses_edit":"expenses_add");
        var html = '<div class="stack">';
        if(canSubmitExpense){ html += '<form class="card stack mm-form-stack' + (editing ? " editing" : "") + '" data-mm-action="submitExpense">' +
          '<h2 class="sec">' + (editing ? "✏️ খরচ বদলান" : "🛒 নতুন খরচ") + "</h2>" +
          '<div><label class="f" for="exp-title">বিবরণ</label>' +
          '<input id="exp-title" class="input" value="' + esc(f.title) + '" placeholder="যেমন: চাল ২৫ কেজি, মাছ-সবজি" /></div>' +
          '<div class="grid2">' +
          '<div><label class="f" for="exp-amount">টাকা (৳)</label>' +
          '<input id="exp-amount" type="number" inputmode="decimal" step="any" class="input" value="' + (f.amount === "" ? "" : f.amount) + '" placeholder="৫০০" /></div>' +
          '<div><label class="f" for="exp-date">তারিখ</label>' +
          '<input id="exp-date" type="date" class="input" value="' + f.date + '" /></div>' +
          '<div><label class="f" for="exp-cat">ধরন</label><select id="exp-cat" class="input">' +
          CATEGORIES.map(function (c) {
            return '<option' + (c === f.category ? " selected" : "") + ">" + c + "</option>";
          }).join("") + "</select></div>" +
          '<div><label class="f" for="exp-paid">কে খরচ করেছেন</label><select id="exp-paid" class="input">' +
          '<option value="">মেসের টাকা থেকে (কারো নামে জমা নয়)</option>' +
          S.members.map(function (m) {
            return '<option value="' + m.id + '"' + (f.paidBy === m.id ? " selected" : "") + ">" + esc(m.name) + "</option>";
          }).join("") + "</select></div></div>" +
          '<p class="small dim mm-style-1097461">বুয়ার বেতন, বাসা ভাড়া, গ্যাস বিল, বিদ্যুৎ বিল ও পানি বিল সক্রিয় সদস্যদের মধ্যে সমান ভাগ হবে; বাজার ও অন্যান্য খরচ মিল রেটে যাবে। কোনো সদস্য নিজের পকেট থেকে খরচ করলে তাকে বেছে নিন — সেই টাকা অটোমেটিক তার নামে জমা হয়ে জমার তালিকায় দেখাবে।</p>';
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<div class="row"><button type="submit" class="btn grow">' +
          (editing ? "বদল সংরক্ষণ করুন" : "খরচ যোগ করুন") + "</button>" +
          (editing ? '<button type="button" class="btn-ghost" data-mm-action="cancelEditExpense">বাতিল</button>' : "") +
          "</div></form>"; }
        html += '<h2 class="sec">এ মাসের খরচ — মোট ' + taka(data.totalExpense) + "</h2>";
        var byCat = CATEGORIES.map(function (c) {
          return { category: c, total: data.expenses.filter(function (e) { return e.category === c; })
            .reduce(function (s, e) { return s + e.amount; }, 0) };
        }).filter(function (c) { return c.total > 0; });
        if (byCat.length > 0) {
          var icons = { "বুয়ার বেতন": "🧹", "বাসা ভাড়া": "🏠", "গ্যাস বিল": "🔥", "বিদ্যুৎ বিল": "💡", "পানি বিল": "🚰", "বাজার": "🛒", "অন্যান্য": "📌" };
          html += '<ul class="plain grid2" aria-label="ধরন অনুযায়ী খরচ">' + byCat.map(function (c) {
            return '<li class="card row mm-style-84j5kh"><span>' +
              icons[c.category] + " " + c.category + "</span><strong>" + taka(c.total) + "</strong></li>";
          }).join("") + "</ul>";
        }
        if (data.expenses.length === 0) html += emptyHtml("এ মাসে এখনো কোনো খরচ ওঠেনি।");
        else {
          html += '<ul class="plain stack-sm">' + data.expenses.map(function (e) {
            var payer = e.paidBy != null ? memberById(e.paidBy) : null;
            return '<li class="card row mm-expense-row' + (ui.editingExpenseId === e.id ? " mm-expense-row-editing" : "") + '">' +
              '<div class="grow"><p class="bold truncate mm-style-1097461">' + esc(e.title) + "</p>" +
              '<p class="small dim mm-style-1097461">' + dateLabel(e.date) + " · " + esc(e.category) +
              (payer ? " · " + esc(payer.name) : "") + "</p></div>" +
              '<p class="bold mm-style-1097461">' + taka(e.amount) + "</p>" +
              (cloudHasPermission("expenses_edit")&&cloudCanMutateRecord(e) ? '<button class="iconbtn" aria-label="' + esc(e.title) + ' খরচ বদলান" data-mm-action="startEditExpense" data-mm-id="' + Number(e.id) + '">✏️</button>' : "") +
              (cloudHasPermission("expenses_delete")&&cloudCanMutateRecord(e) ? '<button class="iconbtn mm-style-7t892x" aria-label="' + esc(e.title) + ' খরচ মুছুন" data-mm-action="deleteExpense" data-mm-id="' + Number(e.id) + '">🗑</button>' : "") + '</li>';
          }).join("") + "</ul>";
        }
        html += "</div>";
        return html;
      }
      function submitExpense(ev) {
        if(!cloudRequirePermission(ui.editingExpenseId!=null?"expenses_edit":"expenses_add"))return false;
        ev.preventDefault();
        var title = $("exp-title").value.trim();
        var amount = Number($("exp-amount").value);
        if (!title) { ui.formError = "খরচের বিবরণ লিখুন (যেমন: চাল, মাছ, সবজি)"; render(); return false; }
        if (!amount || amount <= 0) { ui.formError = "সঠিক টাকার পরিমাণ লিখুন"; render(); return false; }
        ui.formError = "";
        var payload = {
          title: title, amount: amount, date: $("exp-date").value || defaultDate(),
          category: $("exp-cat").value,
          paidBy: $("exp-paid").value ? Number($("exp-paid").value) : null,
          updatedAt:new Date().toISOString()
        };
        if (ui.editingExpenseId != null) {
          var e = S.expenses.find(function (x) { return x.id === ui.editingExpenseId; });
          if (e) { var before = cloneData(e); Object.assign(e, payload); logHistory("সম্পাদনা","খরচ",before,e,e.title); }
          ui.editingExpenseId = null;
          showToast("খরচ বদলানো হয়েছে ✓");
        } else {
          payload.id = S.nextId++;
          payload.ownerUserId=S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null;
          S.expenses.push(payload);
          logHistory("যোগ","খরচ",null,payload,payload.title);
          showToast("খরচ যোগ হয়েছে ✓");
        }
        render();
        return false;
      }
      function startEditExpense(id) {
        if(!cloudRequirePermission("expenses_edit"))return;
        var row=S.expenses.find(function(x){return x.id===id;});if(!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি খরচ সম্পাদনা করতে পারবেন");return;}
        ui.editingExpenseId = id; ui.formError = "";
        render(); window.scrollTo({ top: 0, behavior: "smooth" });
      }
      function cancelEditExpense() { ui.editingExpenseId = null; ui.formError = ""; render(); }
      function deleteExpense(id) {
        if(!cloudRequirePermission("expenses_delete"))return;
        var removed = S.expenses.find(function(e){return e.id===id;});if(removed&&!cloudCanMutateRecord(removed)){showToast("শুধু নিজের তৈরি খরচ মুছতে পারবেন");return;}
        if (removed) logHistory("মুছুন","খরচ",removed,null,removed.title);
        S.expenses = S.expenses.filter(function (e) { return e.id !== id; });
        if (ui.editingExpenseId === id) ui.editingExpenseId = null;
        showToast("খরচ মুছে ফেলা হয়েছে");
        render();
      }

      /* ---------- জমা ---------- */
      function depositsHtml(data) {
        if (data.members.length === 0) return emptyHtml("আগে সদস্য যোগ করুন, তারপর জমা তোলা যাবে।");
        var editing = ui.editingDepositId != null ? S.deposits.find(function(d){return d.id===ui.editingDepositId;}) : null;
        var canSubmitDeposit=cloudHasPermission(editing?"deposits_edit":"deposits_add");
        var html = '<div class="stack">';
        if(canSubmitDeposit){ html += '<form class="card stack mm-form-stack' + (editing ? " editing" : "") + '" data-mm-action="submitDeposit">' +
          '<h2 class="sec">' + (editing ? "✏️ জমার তথ্য বদলান" : "💰 নতুন জমা") + '</h2>' +
          '<div><label class="f" for="dep-member">সদস্য</label><select id="dep-member" class="input">' +
          S.members.map(function (m) { return '<option value="' + m.id + '"' + (editing && editing.memberId===m.id ? " selected" : "") + '>' + esc(m.name) + "</option>"; }).join("") +
          "</select></div>" +
          '<div class="grid2"><div><label class="f" for="dep-amount">টাকা (৳)</label>' +
          '<input id="dep-amount" type="number" inputmode="decimal" step="any" class="input" value="' + (editing ? editing.amount : "") + '" placeholder="৩০০০" /></div>' +
          '<div><label class="f" for="dep-date">তারিখ</label>' +
          '<input id="dep-date" type="date" class="input" value="' + (editing ? esc(editing.date) : defaultDate()) + '" /></div></div>' +
          '<div><label class="f" for="dep-note">নোট (ঐচ্ছিক)</label>' +
          '<input id="dep-note" class="input" value="' + (editing ? esc(editing.note || "") : "") + '" placeholder="যেমন: বিকাশে পাঠিয়েছেন" /></div>';
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<div class="row"><button type="submit" class="btn grow">' + (editing ? "বদল সংরক্ষণ করুন" : "জমা যোগ করুন") + '</button>' +
          (editing ? '<button type="button" class="btn-ghost" data-mm-action="cancelEditDeposit">বাতিল</button>' : "") + '</div></form>'; }
        html += '<h2 class="sec">এ মাসের জমা — মোট ' + taka(data.totalDeposit) + "</h2>";
        var rows = data.deposits.map(function (d) {
          var m = memberById(d.memberId);
          return { key: "dep" + d.id, name: m ? m.name : "", amount: d.amount, date: d.date, sub: d.note, depositId: d.id };
        }).concat(data.expenses.filter(function (e) { return e.paidBy != null; }).map(function (e) {
          var m = memberById(e.paidBy);
          return { key: "exp" + e.id, name: m ? m.name : "", amount: e.amount, date: e.date,
            sub: "নিজের খরচ থেকে জমা · " + e.title, depositId: null };
        })).sort(function (a, b) { return b.date.localeCompare(a.date); });
        if (rows.length === 0) html += emptyHtml("এ মাসে এখনো কোনো জমা ওঠেনি।");
        else {
          html += '<ul class="plain stack-sm">' + rows.map(function (d) {
            return '<li class="card row"><div class="grow"><p class="bold truncate mm-style-1097461">' + esc(d.name) + "</p>" +
              '<p class="small dim mm-style-1097461">' + dateLabel(d.date) + (d.sub ? " · " + esc(d.sub) : "") + "</p></div>" +
              '<p class="bold pos mm-style-1097461">' + taka(d.amount) + "</p>" +
              (d.depositId != null
                ? (cloudHasPermission("deposits_edit")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;})) ? '<button class="iconbtn" aria-label="' + esc(d.name) + '-এর জমা সম্পাদনা" data-mm-action="startEditDeposit" data-mm-id="' + Number(d.depositId) + '">✏️</button>' : "") +
                  (cloudHasPermission("deposits_delete")&&cloudCanMutateRecord(S.deposits.find(function(x){return x.id===d.depositId;})) ? '<button class="iconbtn mm-style-7t892x" aria-label="' + esc(d.name) + '-এর জমা মুছুন" data-mm-action="deleteDeposit" data-mm-id="' + Number(d.depositId) + '">🗑</button>' : "")
                : '<span class="iconbtn dim" title="খরচের পেজ থেকে মুছতে হবে">🛒</span>') +
              "</li>";
          }).join("") + "</ul>";
        }
        html += '<p class="small dim center mm-style-1097461">🛒 চিহ্নিত জমাগুলো সদস্যের নিজের খরচ থেকে এসেছে — মুছতে বা সম্পাদনা করতে খরচের পেজে যান।</p></div>';
        return html;
      }
      function submitDeposit(ev) {
        if(!cloudRequirePermission(ui.editingDepositId!=null ? "deposits_edit" : "deposits_add"))return false;
        ev.preventDefault();
        var memberId = Number($("dep-member").value), amount = Number($("dep-amount").value);
        if (!memberId) { ui.formError = "সদস্য বেছে নিন"; render(); return false; }
        if (!amount || amount <= 0) { ui.formError = "সঠিক টাকার পরিমাণ লিখুন"; render(); return false; }
        ui.formError = "";
        var payload = { memberId: memberId, amount: amount, date: $("dep-date").value || defaultDate(), note: $("dep-note").value.trim(), updatedAt:new Date().toISOString() };
        if (ui.editingDepositId != null) {
          var dep = S.deposits.find(function(d){return d.id===ui.editingDepositId;});
          if (dep) { var before = cloneData(dep); Object.assign(dep,payload); logHistory("সম্পাদনা","জমা",before,dep,(memberById(memberId)||{}).name || "জমা"); }
          ui.editingDepositId = null; showToast("জমার তথ্য বদলানো হয়েছে ✓");
        } else {
          payload.id = S.nextId++; payload.ownerUserId=S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null; S.deposits.push(payload);
          logHistory("যোগ","জমা",null,payload,(memberById(memberId)||{}).name || "জমা"); showToast("জমা যোগ হয়েছে ✓");
        }
        render(); return false;
      }
      function startEditDeposit(id) {
        if(!cloudRequirePermission("deposits_edit"))return;var row=S.deposits.find(function(x){return x.id===id;});if(!cloudCanMutateRecord(row)){showToast("শুধু নিজের তৈরি জমা সম্পাদনা করতে পারবেন");return;}
        ui.editingDepositId=id; ui.formError=""; render(); window.scrollTo({top:0,behavior:"smooth"});
      }
      function cancelEditDeposit(){ui.editingDepositId=null;ui.formError="";render();}
      function deleteDeposit(id) {
        if(!cloudRequirePermission("deposits_delete"))return;
        var removed = S.deposits.find(function(d){return d.id===id;});if(removed&&!cloudCanMutateRecord(removed)){showToast("শুধু নিজের তৈরি জমা মুছতে পারবেন");return;}
        if (removed) logHistory("মুছুন","জমা",removed,null,(memberById(removed.memberId)||{}).name || "জমা");
        S.deposits = S.deposits.filter(function (d) { return d.id !== id; });
        showToast("জমা মুছে ফেলা হয়েছে");
        render();
      }

      /* ---------- সদস্য ---------- */
      function membersHtml(data) {
        var canManageMembers=cloudHasPermission("members_manage");
        var html = '<div class="stack">';
        if(canManageMembers){ html += '<form class="card stack mm-style-1web8hx" data-mm-action="submitMember">' +
          '<h2 class="sec">👥 নতুন সদস্য</h2>' +
          '<div><label class="f" for="mem-name">নাম</label>' +
          '<input id="mem-name" class="input" placeholder="যেমন: রাহিম" /></div>' +
          '<div><label class="f" for="mem-phone">হোয়াটসঅ্যাপ নম্বর (ঐচ্ছিক)</label>' +
          '<input id="mem-phone" type="tel" class="input" placeholder="01XXXXXXXXX" /></div>' +
          '<div class="row">' +
          (ui.newMemberPhoto
            ? '<img class="avatar md" src="' + ui.newMemberPhoto + '" alt="বেছে নেওয়া ছবি" />'
            : '<span class="avatar md mm-style-ow9qc5" aria-hidden="true">📷</span>') +
          '<label class="filebtn">' + (ui.newMemberPhoto ? "ছবি বদলান" : "ছবি যোগ করুন (ঐচ্ছিক)") +
          '<input aria-label="নতুন সদস্যের ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickNewPhoto" /></label>' +
          (ui.newMemberPhoto ? '<button type="button" class="iconbtn mm-style-fba6d5" data-mm-action="clearNewPhoto">ছবি বাদ দিন</button>' : "") +
          "</div>";
        if (ui.formError) html += '<p class="err" role="alert">' + esc(ui.formError) + "</p>";
        html += '<button type="submit" class="btn mm-style-akjizx">সদস্য যোগ করুন</button></form>'; }

        var editing = ui.editingMemberId != null ? memberById(ui.editingMemberId) : null;
        if (editing && canManageMembers) {
          html += '<form class="card stack editing mm-style-1web8hx" data-mm-action="submitEditMember">' +
            '<h2 class="sec">তথ্য বদলান</h2>' +
            '<div><label class="f" for="edit-name">নাম</label>' +
            '<input id="edit-name" class="input" value="' + esc(editing.name) + '" /></div>' +
            '<div><label class="f" for="edit-phone">হোয়াটসঅ্যাপ নম্বর</label>' +
            '<input id="edit-phone" type="tel" class="input" value="' + esc(editing.phone) + '" /></div>' +
            '<div class="row">' + avatarHtml(editing, "md") +
            '<label class="filebtn">' + (editing.photo ? "📷 ছবি বদলান" : "📷 ছবি যোগ করুন") +
            '<input aria-label="' + esc(editing.name) + '-এর ছবি বেছে নিন" type="file" accept="image/*" class="hidden-file" data-mm-action="pickEditPhoto" /></label>' +
            (editing.photo ? '<button type="button" class="iconbtn mm-style-fba6d5" data-mm-action="removeEditPhoto">ছবি মুছুন</button>' : "") +
            "</div>" +
            '<label class="check"><input type="checkbox" id="edit-active"' + (editing.active ? " checked" : "") +
            ' /> সক্রিয় সদস্য (মিলের তালিকায় থাকবেন, ভাড়া-বিলের ভাগ পাবেন)</label>' +
            '<div class="row"><button type="submit" class="btn grow">সংরক্ষণ করুন</button>' +
            '<button type="button" class="btn-ghost" data-mm-action="cancelEditMember">বাতিল</button></div></form>';
        }

        html += '<h2 class="sec">সদস্য তালিকা (' + bn(data.members.length) + " জন)</h2>";
        if (data.members.length === 0) html += emptyHtml("এখনো কোনো সদস্য নেই। উপরে নাম লিখে প্রথম সদস্য যোগ করুন।");
        else {
          html += '<ul class="plain stack-sm">' + data.members.map(function (m) {
            var row = '<li class="card' + (m.active ? "" : " mm-member-inactive") + '"><div class="row">' +
              avatarHtml(m) +
              '<button class="member-btn grow" aria-label="' + esc(m.name) + '-এর প্রোফাইল ও বিবরণী দেখুন" data-mm-action="openProfile" data-mm-id="' + Number(m.id) + '">' +
              '<span class="grow"><span class="bold truncate mm-style-16x7aca">' + esc(m.name) + (m.active ? "" : " (নিষ্ক্রিয়)") + "</span>" +
              '<span class="small dim mm-style-16x7aca">' + esc(m.phone || "নম্বর নেই") +
              " · জমা " + taka(m.deposit) + " · মিল " + num(m.meals) + " · ব্যক্তিগত তথ্য ›</span></span></button>" +
              (cloudHasPermission("members_manage")&&cloudCanMutateRecord(m) ? '<button class="iconbtn" aria-label="' + esc(m.name) + '-এর তথ্য বদলান" data-mm-action="startEditMember" data-mm-id="' + Number(m.id) + '">✏️</button>' : "") +
              (S.cloudSession && (!S.cloudProfile || S.cloudProfile.role !== "admin") ? "" : '<button class="iconbtn" aria-label="' + esc(m.name) + '-কে মুছুন" data-mm-action="askDeleteMember" data-mm-id="' + Number(m.id) + '">🗑</button>') + '</div>';
            if (ui.confirmDeleteId === m.id) {
              row += '<div class="confirm"><p class="mm-style-1w1t4d4">' + esc(m.name) +
                "-কে মুছলে তার সব জমা ও মিলের হিসাবও মুছে যাবে। নিশ্চিত?</p>" +
                '<div class="row"><button class="danger-btn" data-mm-action="deleteMember" data-mm-id="' + Number(m.id) + '">হ্যাঁ, মুছুন</button>' +
                '<button class="btn-ghost" data-mm-action="askDeleteMember">না, থাক</button></div></div>';
            }
            return row + "</li>";
          }).join("") + "</ul>";
        }
        html += "</div>";
        return html;
      }
      function submitMember(ev) {
        if(!cloudRequirePermission("members_manage"))return false;
        ev.preventDefault();
        var name = $("mem-name").value.trim();
        if (!name) { ui.formError = "সদস্যের নাম লিখুন"; render(); return false; }
        ui.formError = "";
        var member = { id: S.nextId++, name: name, phone: $("mem-phone").value.trim(),
          photo: ui.newMemberPhoto, active: true, ownerUserId: S.cloudSession&&S.cloudSession.user?S.cloudSession.user.id:null, updatedAt:new Date().toISOString() };
        S.members.push(member);
        logHistory("যোগ","সদস্য",null,member,name);
        ui.newMemberPhoto = null;
        showToast("সদস্য যোগ হয়েছে ✓");
        render();
        return false;
      }
      function startEditMember(id) { if(!cloudRequirePermission("members_manage"))return;var m=memberById(id);if(!cloudCanMutateRecord(m)){showToast("শুধু নিজের তৈরি সদস্য সম্পাদনা করতে পারবেন");return;}ui.editingMemberId = id; render(); }
      function cancelEditMember() { ui.editingMemberId = null; render(); }
      function submitEditMember(ev) {
        if(!cloudRequirePermission("members_manage"))return false;
        ev.preventDefault();
        var m = memberById(ui.editingMemberId);if(m&&!cloudCanMutateRecord(m)){showToast("শুধু নিজের তৈরি সদস্য সম্পাদনা করতে পারবেন");return false;}
        var name = $("edit-name").value.trim();
        if (m && name) {
          var before = cloneData(m);
          m.name = name;
          m.phone = $("edit-phone").value.trim();
          m.active = $("edit-active").checked;
          m.updatedAt=new Date().toISOString();
          logHistory("সম্পাদনা","সদস্য",before,m,m.name);
        }
        ui.editingMemberId = null;
        showToast("সদস্যের তথ্য বদলেছে ✓");
        render();
        return false;
      }
      function askDeleteMember(id) { ui.confirmDeleteId = id; render(); }
      function deleteMember(id) {
        if(S.cloudSession&&(!S.cloudProfile||S.cloudProfile.role!=="admin"||S.cloudProfile.status!=="active")){showToast("শুধু সক্রিয় Admin সদস্য মুছতে পারবেন");return;}
        if(!cloudRequirePermission("members_manage")||!cloudRequirePermission("meals_delete")||!cloudRequirePermission("deposits_delete")||!cloudRequirePermission("expenses_edit"))return;
        var oldMember = memberById(id);if(oldMember&&!cloudCanMutateRecord(oldMember)){showToast("শুধু নিজের তৈরি সদস্য মুছতে পারবেন");return;}
        if(!S.cloudProfile||S.cloudProfile.role!=="admin"){var linkedOtherData=S.deposits.some(function(d){return d.memberId===id&&!cloudCanMutateRecord(d);})||S.meals.some(function(m){return m.memberId===id&&!cloudCanMutateRecord(m);})||S.expenses.some(function(e){return e.paidBy===id&&!cloudCanMutateRecord(e);});if(linkedOtherData){showToast("এই সদস্যের সঙ্গে অন্য ব্যবহারকারীর তৈরি তথ্য যুক্ত আছে—Admin-এর সাহায্য নিন");return;}}
        if (oldMember) logHistory("মুছুন","সদস্য",{member:oldMember,
          deposits:S.deposits.filter(function(d){return d.memberId===id;}),
          meals:S.meals.filter(function(m){return m.memberId===id;}),
          linkedExpenses:S.expenses.filter(function(e){return e.paidBy===id;})},null,oldMember.name);
        S.members = S.members.filter(function (m) { return m.id !== id; });
        S.deposits = S.deposits.filter(function (d) { return d.memberId !== id; });
        S.meals = S.meals.filter(function (m) { return m.memberId !== id; });
        S.expenses.forEach(function (e) { if (e.paidBy === id) e.paidBy = null; });
        ui.confirmDeleteId = null;
        if (ui.editingMemberId === id) ui.editingMemberId = null;
        showToast("সদস্য মুছে ফেলা হয়েছে");
        render();
      }

      var cloudSyncTimer = null;
      var cloudApplyingRemote = false;
      var cloudUsersCache = [];
      var cloudPermissionCache = {};
      var lastCloudSnapshot = null;
