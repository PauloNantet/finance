// --- LOGIN ---
// Sem token salvo: redireciona para a tela de login e para o script
if (!localStorage.getItem('fin_token')) {
    window.location.href = 'login.html';
    throw new Error('Sem sessão: redirecionando para login');
}

function authHeaders() {
    return { 'Authorization': 'Bearer ' + (localStorage.getItem('fin_token') || '') };
}

function logoutForced() {
    localStorage.removeItem('fin_token');
    window.location.href = 'login.html';
}

const transactionList = document.getElementById('transaction-list');
const transactionListIncome = document.getElementById('transaction-list-income');
const totalBalance = document.getElementById('total-balance');
const totalIncome = document.getElementById('total-income');
const totalExpense = document.getElementById('total-expense');
const btnAddInline = document.getElementById('btn-add-inline');
const btnAddIncome = document.getElementById('btn-add-income');

const btnSaveDb = document.getElementById('btn-save-db');
const btnLoadDb = document.getElementById('btn-load-db');
const inputDb = document.getElementById('input-db');

const settingsOverlay = document.getElementById('settings-overlay');
const btnSettings = document.getElementById('btn-settings');
const btnCloseSettings = document.getElementById('btn-close-settings');
const btnTheme = document.getElementById('btn-theme');
const themeIcon = document.getElementById('theme-icon');

// Theme toggle
btnTheme.addEventListener('click', function() {
  const current = document.body.dataset.theme;
  const next = current === 'white' ? '' : 'white';
  document.body.dataset.theme = next;
  localStorage.setItem('fatura_theme', next || '');
  themeIcon.textContent = next === 'white' ? '☀️' : '🌙';
});

// Apply saved theme icon on load
(function() {
  const saved = localStorage.getItem('fatura_theme');
  if (saved) {
    themeIcon.textContent = saved === 'white' ? '☀️' : '🌙';
  } else {
    themeIcon.textContent = '🌙';
  }
})();

// Calendário abre clicando no input de data (ícone removido via CSS)
document.addEventListener('click', (e) => {
  const el = e.target && e.target.closest ? e.target.closest('input[type="date"]') : null;
  if (!el || el.disabled || el.readOnly) return;
  if (typeof el.showPicker === 'function') {
    try { el.showPicker(); } catch (err) { /* picker já aberto ou sem suporte */ }
  }
});

// Some a borda vermelha ao preencher o campo
document.addEventListener('input', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('input-error') && e.target.value) {
    e.target.classList.remove('input-error');
  }
});
document.addEventListener('change', (e) => {
  if (e.target && e.target.classList && e.target.classList.contains('input-error') && e.target.value) {
    e.target.classList.remove('input-error');
  }
});

// Drag-to-scroll for table containers
document.querySelectorAll('.table-container').forEach(function(container) {
  var isDown = false;
  var startX, scrollLeft;

  container.addEventListener('mousedown', function(e) {
    isDown = true;
    container.classList.add('dragging');
    startX = e.pageX - container.offsetLeft;
    scrollLeft = container.scrollLeft;
  });

  container.addEventListener('mouseleave', function() {
    isDown = false;
    container.classList.remove('dragging');
  });

  container.addEventListener('mouseup', function() {
    isDown = false;
    container.classList.remove('dragging');
  });

  container.addEventListener('mousemove', function(e) {
    if (!isDown) return;
    e.preventDefault();
    var x = e.pageX - container.offsetLeft;
    var walk = (x - startX) * 1.5;
    container.scrollLeft = scrollLeft - walk;
  });
});

const selectCategory = document.getElementById('category');
const selectPayment = document.getElementById('payment');
const selectUser = document.getElementById('user');
const selectStatus = document.getElementById('status');
const inputPaymentDate = document.getElementById('payment-date');
// Aba Receitas (sufixo -income)
const selectCategoryIncome = document.getElementById('category-income');
const selectPaymentIncome = document.getElementById('payment-income');
const selectUserIncome = document.getElementById('user-income');
const selectStatusIncome = document.getElementById('status-income');
const inputPaymentDateIncome = document.getElementById('payment-date-income');

let transactions = [];
let configs = {
    category: [], user: [], userContacts: {}, payment: [], paymentIncome: [], status: [], type: ['Receita', 'Despesa'], titular: '', descriptions: []
};

function findPaymentCfg(name) {
    return (configs.payment || []).find(p => p.name === name)
        || (configs.paymentIncome || []).find(p => p.name === name)
        || { startDay: 1, avista: true, color: '#777' };
}

function setTitular(val) {
    console.log('Definindo titular como:', val);
    configs.titular = val;
    renderTitularOptions();
    const uInc = document.getElementById('user-income');
    if (uInc && val) uInc.value = val;
    saveToServer().then(() => {
        console.log('Titular salvo com sucesso!');
        populateSelects();
        if (document.getElementById('content-summary').classList.contains('active')) {
            renderSummary();
        }
    });
}

let activeFilters = {
    year: [], month: [], day: [], payment: [], paymentIncome: [], user: [], userIncome: [], category: [], status: [], type: []
};

let activeMultiSelect = {
    year: false, month: false, day: false, payment: false, paymentIncome: false, user: false, userIncome: false, category: false, status: false, type: false
};

let editingId = null;
let sortConfig = { key: 'date', direction: 'desc' };

const monthNames = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const dayNames = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

function formatCurrency(v) { return parseFloat(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }); }

function closingDayOf(pay) {
    return pay.closingDay ?? pay.startDay ?? 1;
}
function dueDayOf(pay) {
    return pay.dueDay ?? closingDayOf(pay);
}

function lastDayOf(y, m) { return new Date(y, m + 1, 0).getDate(); }
function fmtYMD(y, m, d) {
    return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
// Próxima ocorrência do dia `day` ESTRITAMENTE após `fromStr` (sempre pra frente)
function nextOccurrence(fromStr, day) {
    let y = parseInt(fromStr.slice(0, 4));
    let m = parseInt(fromStr.slice(5, 7)) - 1;
    const d = parseInt(fromStr.slice(8, 10));
    day = Math.min(Math.max(day, 1), 31);
    if (Math.min(day, lastDayOf(y, m)) > d) return fmtYMD(y, m, Math.min(day, lastDayOf(y, m)));
    m++;
    if (m > 11) { m = 0; y++; }
    return fmtYMD(y, m, Math.min(day, lastDayOf(y, m)));
}

// Vencimento fatura: próximo fechamento após a compra, depois próximo vencimento após o fechamento.
// Ex BV (fecha 29, vence 5): compra 28/9 → fecha 29/9 → vence 5/10; compra 29/9 → fecha 29/10 → vence 5/11.
// À vista (Dinheiro/Pix): vence no dia da compra.
function dueDateStr(t) {
    if (!t.date) return '';
    const pay = findPaymentCfg(t.payment);
    if (pay.avista) return t.date;
    const closingDate = nextOccurrence(t.date, closingDayOf(pay));
    return nextOccurrence(closingDate, dueDayOf(pay));
}

// Mês de referência = mês do VENCIMENTO (fatura "de outubro" = vence em outubro).
function getReferenceMonth(dateStr, paymentName) {
    if (!dateStr) return { month: -1, year: 0, name: '' };
    const pay = findPaymentCfg(paymentName);
    // À vista: vale do dia 1 ao último — mês da compra
    if (pay.avista) {
        const date = new Date(dateStr + 'T00:00:00');
        return { month: date.getMonth(), year: date.getFullYear(), name: monthNames[date.getMonth()] };
    }
    const due = dueDateStr({ date: dateStr, payment: paymentName });
    const month = parseInt(due.slice(5, 7)) - 1;
    const year = parseInt(due.slice(0, 4));
    return { month, year, name: monthNames[month] };
}

function migratePayments(list) {
    if (!Array.isArray(list)) return [];
    return list.map(p => {
        const closing = p.closingDay ?? p.startDay ?? 1;
        const isAvista = p.avista ?? /^(dinheiro|pix)$/i.test((p.name || '').trim());
        return {
            name: p.name,
            closingDay: closing,
            dueDay: p.dueDay ?? closing,
            avista: !!isAvista,
            color: p.color || '#4a90e2'
        };
    });
}

function parseInstallment(desc) {
    const m = desc.match(/^(.*) \((\d+)\/(\d+)\)(?: \(R\$[ \u00A0][\d.,]+\))?$/);
    return m ? { base: m[1], current: parseInt(m[2]), total: parseInt(m[3]) } : null;
}

function makeInstallmentDesc(base, current, total, amount) {
    const totalVal = parseFloat(amount) * total;
    const fmt = totalVal.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00A0/g, ' ');
    return `${base} (${current}/${total}) (${fmt})`;
}

function addMonths(dateStr, n) {
    const d = new Date(dateStr + 'T00:00:00');
    const day = d.getDate();
    d.setMonth(d.getMonth() + n);
    if (d.getDate() !== day) d.setDate(0);
    return d.toISOString().split('T')[0];
}

function setupDescAutocompleteFor(inputId, dropdownId) {
    const input = document.getElementById(inputId);
    const dropdown = document.getElementById(dropdownId);
    if (!input || !dropdown || input.dataset.autocompleteSetup) return;
    input.dataset.autocompleteSetup = '1';

    function positionDropdown(container, inp) {
        const rect = inp.getBoundingClientRect();
        container.style.left = rect.left + 'px';
        container.style.top = (rect.bottom) + 'px';
        container.style.width = rect.width + 'px';
    }

    function showSuggestions(container, inp) {
        const val = inp.value.trim().toLowerCase();
        container.innerHTML = '';
        if (!val) { container.style.display = 'none'; return; }
        const matches = (configs.descriptions || []).filter(kw => kw.toLowerCase().includes(val));
        if (matches.length === 0) { container.style.display = 'none'; return; }
        matches.forEach(kw => {
            const div = document.createElement('div');
            div.className = 'autocomplete-item';
            div.textContent = kw;
            div.onclick = () => { inp.value = kw; container.style.display = 'none'; };
            container.appendChild(div);
        });
        positionDropdown(container, inp);
        container.style.display = 'block';
    }

    input.addEventListener('input', () => showSuggestions(dropdown, input));
    document.addEventListener('click', (e) => {
        if (!dropdown.contains(e.target) && e.target !== input) dropdown.style.display = 'none';
    });
    window.addEventListener('scroll', () => { if (dropdown.style.display === 'block') positionDropdown(dropdown, input); }, true);
    window.addEventListener('resize', () => { if (dropdown.style.display === 'block') positionDropdown(dropdown, input); });
}

function setupDescAutocomplete() {
    setupDescAutocompleteFor('description', 'desc-autocomplete');
    setupDescAutocompleteFor('description-income', 'desc-autocomplete-income');
    const input = document.getElementById('description');
    const editInputs = () => document.querySelectorAll('input[id^="edit-desc-"]');
    const dropdown = document.getElementById('desc-autocomplete');
    if (!input || !dropdown) return;

    function positionDropdown(container, inp) {
        const rect = inp.getBoundingClientRect();
        container.style.left = rect.left + 'px';
        container.style.top = (rect.bottom) + 'px';
        container.style.width = rect.width + 'px';
    }

    function showSuggestions(container, inp) {
        const val = inp.value.trim().toLowerCase();
        container.innerHTML = '';
        if (!val) { container.style.display = 'none'; return; }
        const matches = (configs.descriptions || []).filter(kw => kw.toLowerCase().includes(val));
        if (matches.length === 0) { container.style.display = 'none'; return; }
        matches.forEach(kw => {
            const div = document.createElement('div');
            div.className = 'autocomplete-item';
            div.textContent = kw;
            div.onclick = () => { inp.value = kw; container.style.display = 'none'; };
            container.appendChild(div);
        });
        positionDropdown(container, inp);
        container.style.display = 'block';
    }

    input.addEventListener('input', () => showSuggestions(dropdown, input));
    document.addEventListener('click', (e) => {
        if (!dropdown.contains(e.target) && e.target !== input) dropdown.style.display = 'none';
    });
    window.addEventListener('scroll', () => { if (dropdown.style.display === 'block') positionDropdown(dropdown, input); }, true);
    window.addEventListener('resize', () => { if (dropdown.style.display === 'block') positionDropdown(dropdown, input); });

    const observer = new MutationObserver(() => {
        editInputs().forEach(inp => {
            if (!inp.dataset.autocompleteSetup) {
                inp.dataset.autocompleteSetup = '1';
                const parent = inp.parentElement;
                let dd = parent.querySelector('.autocomplete-dropdown');
                if (!dd) {
                    dd = document.createElement('div');
                    dd.className = 'autocomplete-dropdown';
                    parent.appendChild(dd);
                }
                inp.addEventListener('input', () => showSuggestions(dd, inp));
                document.addEventListener('click', (e) => {
                    if (!dd.contains(e.target) && e.target !== inp) dd.style.display = 'none';
                });
                window.addEventListener('scroll', () => { if (dd.style.display === 'block') positionDropdown(dd, inp); }, true);
                window.addEventListener('resize', () => { if (dd.style.display === 'block') positionDropdown(dd, inp); });
            }
        });
    });
    observer.observe(document.getElementById('transaction-list'), { childList: true, subtree: true });
    const incomeList = document.getElementById('transaction-list-income');
    if (incomeList) observer.observe(incomeList, { childList: true, subtree: true });
}

function updateMonthInput(v, suffix) {
    suffix = suffix || '';
    const display = document.getElementById('month-display' + suffix);
    const payEl = document.getElementById('payment' + suffix);
    if (!display) return;
    if (!v) { display.value = ''; return; }
    const ref = getReferenceMonth(v, payEl ? payEl.value : '');
    display.value = ref.name;
}

function togglePaymentDateInput(suffix) {
    suffix = suffix || '';
    const statusEl = document.getElementById('status' + suffix);
    const payDateEl = document.getElementById('payment-date' + suffix);
    if (!statusEl || !payDateEl) return;
    if (statusEl.value === 'Pago') {
        payDateEl.disabled = false;
    } else {
        payDateEl.disabled = true;
        payDateEl.value = '';
    }
}

// --- PERSISTÊNCIA DE FILTROS ---
function saveFiltersState() {
    localStorage.setItem('fin_active_filters_v2', JSON.stringify(activeFilters));
    localStorage.setItem('fin_multi_select_v2', JSON.stringify(activeMultiSelect));
}

function loadFiltersState() {
    const savedFilters = localStorage.getItem('fin_active_filters_v2');
    const savedMulti = localStorage.getItem('fin_multi_select_v2');
    if (savedFilters) {
        const parsed = JSON.parse(savedFilters);
        activeFilters = { ...activeFilters, ...parsed };
    }
    if (savedMulti) {
        const parsed = JSON.parse(savedMulti);
        activeMultiSelect = { ...activeMultiSelect, ...parsed };
    }
}

// --- API ---
const API_URL = '/api/data';
async function saveToServer() {
    // Garantir que o titular atual faça parte do objeto enviado
    const dataToSave = { 
        transactions, 
        configs: { ...configs } 
    };
    
    try {
        const response = await fetch(API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify(dataToSave)
        });

        if (response.status === 401) { logoutForced(); return; }
        if (!response.ok) {
            const errorMsg = `Erro ${response.status}: O servidor não aceitou os dados (talvez o arquivo esteja grande demais).`;
            alert(errorMsg);
            throw new Error(errorMsg);
        }

        localStorage.setItem('fin_tx', JSON.stringify(transactions));
        localStorage.setItem('fin_cfg', JSON.stringify(configs));
        console.log('Dados salvos no servidor e no LocalStorage.');
    } catch (e) { 
        console.error('Erro ao salvar no servidor:', e);
        localStorage.setItem('fin_tx', JSON.stringify(transactions));
        localStorage.setItem('fin_cfg', JSON.stringify(configs));
    }
}

async function loadData() {
    try {
        const res = await fetch(API_URL, { headers: authHeaders() });
        if (res.status === 401) { logoutForced(); return; }
        if (res.ok) {
            const data = await res.json();
            transactions = data.transactions || [];
            
            // Preservar o titular local se o do servidor vier vazio
            const localCfg = JSON.parse(localStorage.getItem('fin_cfg')) || {};
            const serverCfg = data.configs || {};
            
            configs = {
                ...configs,
                ...serverCfg,
                titular: serverCfg.titular || localCfg.titular || ''
            };

            if (!configs.type || configs.type.length === 0) configs.type = ['Receita', 'Despesa'];
            if (!configs.userContacts || typeof configs.userContacts !== 'object' || Array.isArray(configs.userContacts)) configs.userContacts = {};
            (configs.user || []).forEach(u => {
                if (!(u in configs.userContacts)) configs.userContacts[u] = '';
            });
            if (!Array.isArray(configs.payment)) configs.payment = [];
            // Migração: Tipo Receita separado. Se ainda não existe, inicia com Dinheiro + Pix (usados hoje em receitas)
            if (!Array.isArray(configs.paymentIncome) || configs.paymentIncome.length === 0) {
                if (serverCfg.paymentIncome && serverCfg.paymentIncome.length > 0) {
                    configs.paymentIncome = serverCfg.paymentIncome;
                } else {
                    const incomeNames = [...new Set(transactions.filter(t => t.type === 'income').map(t => t.payment).filter(Boolean))];
                    const base = incomeNames.length > 0 ? incomeNames : ['Dinheiro', 'Pix'];
                    configs.paymentIncome = base.map(n => {
                        const found = (configs.payment || []).find(p => p.name === n);
                        return found ? { ...found } : { name: n, closingDay: 1, dueDay: 1, avista: true, color: '#4a90e2' };
                    });
                }
            }
            // Migração fechamento/vencimento (startDay -> closingDay/dueDay, Dinheiro/Pix à vista)
            configs.payment = migratePayments(configs.payment);
            configs.paymentIncome = migratePayments(configs.paymentIncome);
            console.log('Dados carregados. Titular atual:', configs.titular);
        }
    } catch (e) {
        transactions = JSON.parse(localStorage.getItem('fin_tx')) || [];
        const savedCfg = JSON.parse(localStorage.getItem('fin_cfg'));
        if (savedCfg) configs = { ...configs, ...savedCfg };
        configs.payment = migratePayments(configs.payment);
        configs.paymentIncome = migratePayments(configs.paymentIncome);
    }
}

// --- FILTROS (SLICERS) ---
function getTxValue(t, key) {
    if (key === 'year') return getReferenceMonth(t.date, t.payment).year.toString();
    if (key === 'month') return getReferenceMonth(t.date, t.payment).name;
    if (key === 'day') return new Date(t.date + 'T00:00:00').getDate().toString();
    if (key === 'type') return t.type === 'income' ? (configs.type[0] || 'Receita') : (configs.type[1] || 'Despesa');
    if (key === 'paymentIncome') return t.payment;
    if (key === 'userIncome') return t.user;
    return t[key];
}

// Na aba Receitas o slicer de Usuário controla o filtro próprio dela (userIncome)
function isIncomeTabActive() {
    return !!document.getElementById('content-income')?.classList.contains('active');
}
function mapFilterKey(key) {
    return (key === 'user' && isIncomeTabActive()) ? 'userIncome' : key;
}

function renderSlicers() {
    // Pegar todos os anos únicos das transações
    let years = [...new Set(transactions.map(t => getReferenceMonth(t.date, t.payment).year))].sort((a,b) => b-a);
    if (years.length === 0) years.push(new Date().getFullYear());

    createSlicerOptions('year', years.map(String));
    createSlicerOptions('month', monthNames);

    // Gerar dias de 1 a 31
    const days = Array.from({length: 31}, (_, i) => (i + 1).toString());
    createSlicerOptions('day', days);

    createSlicerOptions('payment', (configs.payment || []).map(p => p.name));
    createSlicerOptions('paymentIncome', (configs.paymentIncome || []).map(p => p.name));
    createSlicerOptions('user', configs.user);
    createSlicerOptions('category', configs.category);
    createSlicerOptions('status', configs.status);
    createSlicerOptions('type', configs.type);

    // Atualizar visual dos botões de multi-seleção (slicer 'user' segue o filtro da aba ativa)
    const multiStates = { ...activeMultiSelect };
    delete multiStates.userIncome;
    multiStates.user = isIncomeTabActive() ? activeMultiSelect.userIncome : activeMultiSelect.user;
    Object.keys(multiStates).forEach(k => {
        const btn = document.querySelector(`#slicer-${k} .btn-multi`);
        if (btn) btn.classList.toggle('active', multiStates[k]);
    });
}

function createSlicerOptions(key, options) {
    const container = document.getElementById(`options-${key}`);
    if (!container) return;
    const slicerParent = container.closest('.slicer');
    container.innerHTML = '';
    
    // Configurar colunas baseadas na quantidade de opções
    container.classList.remove('cols-1', 'cols-2', 'cols-3');
    slicerParent.classList.remove('grow-1', 'grow-2', 'grow-3');

    let cols = 1;
    if (options.length > 12) cols = 3;
    else if (options.length > 6) cols = 2;

    container.classList.add(`cols-${cols}`);
    slicerParent.classList.add(`grow-${cols}`);

    // Lógica Excel: Verificar quais opções têm dados considerando os OUTROS filtros
    // 'type' ignorado (cada aba é fixa no seu tipo); o filtro de Tipo da aba corrente entra no cross
    const isIncomeTab = isIncomeTabActive();
    const tabType = isIncomeTab ? 'income' : 'expense';
    const payKey = isIncomeTab ? 'paymentIncome' : 'payment';
    // Usuário da aba corrente (user na Despesas, userIncome na Receitas)
    const userKey = isIncomeTab ? 'userIncome' : 'user';
    key = mapFilterKey(key);
    if (!Array.isArray(activeFilters[key])) activeFilters[key] = [];
    const otherFiltersKeys = Object.keys(activeFilters).filter(k => k !== key && k !== 'type' && k !== 'payment' && k !== 'paymentIncome' && k !== 'user' && k !== 'userIncome');
    // Demais slicers reagem ao Tipo marcado (ex.: Nubank marcado → só aparece quem tem dados nela)
    if (key !== 'payment' && key !== 'paymentIncome') otherFiltersKeys.push(payKey);
    if (key !== 'user' && key !== 'userIncome') otherFiltersKeys.push(userKey);
    // payment só enxerga despesas e paymentIncome só receitas (evita receita do titular
    // liberar opção de Tipo na aba Despesas, e despesa alheia liberar Tipo na aba Receitas);
    // nos demais slicers, considerar apenas transações do tipo da aba corrente
    const pool = key === 'payment' ? transactions.filter(t => t.type === 'expense')
        : key === 'paymentIncome' ? transactions.filter(t => t.type === 'income')
        : transactions.filter(t => t.type === tabType);
    const processedOptions = options.map(opt => {
        const isActive = activeFilters[key].includes(opt);
        
        // Verificar se existe alguma transação que satisfaça OS OUTROS filtros E esta opção
        const hasData = pool.some(t => {
            // Primeiro checar se a transação bate com a opção atual deste slicer
            if (getTxValue(t, key) !== opt) return false;
            
            // Depois checar se bate com todos os outros filtros ativos
            return otherFiltersKeys.every(otherKey => {
                const activeVals = activeFilters[otherKey];
                if (activeVals.length === 0) return true;
                return activeVals.includes(getTxValue(t, otherKey));
            });
        });

        return { value: opt, hasData, isActive };
    });

    // Ordenar: primeiro os que têm dados (hasData: true), depois os que não têm
    processedOptions.sort((a, b) => {
        if (a.hasData && !b.hasData) return -1;
        if (!a.hasData && b.hasData) return 1;
        // Se ambos forem iguais no hasData, mantém a ordem original das options (especialmente importante para meses e dias)
        return options.indexOf(a.value) - options.indexOf(b.value);
    });

    processedOptions.forEach(optObj => {
        const btn = document.createElement('button');
        btn.className = 'slicer-opt';
        if (optObj.isActive) btn.classList.add('active');
        if (!optObj.hasData) btn.classList.add('unavailable');
        // Sem dados = desabilitado (não clicável), exceto se for a opção ativa (para poder desmarcar)
        if (!optObj.hasData && !optObj.isActive) btn.disabled = true;
        
        btn.textContent = optObj.value;
        btn.onclick = () => toggleFilter(key, optObj.value);
        container.appendChild(btn);
    });
}

function toggleMultiSelect(key, btn) {
    key = mapFilterKey(key);
    activeMultiSelect[key] = !activeMultiSelect[key];
    btn.classList.toggle('active', activeMultiSelect[key]);
    saveFiltersState();
}

function toggleFilter(key, value) {
    key = mapFilterKey(key);
    if (!Array.isArray(activeFilters[key])) activeFilters[key] = [];
    const idx = activeFilters[key].indexOf(value);
    
    if (activeMultiSelect[key]) {
        if (idx > -1) activeFilters[key].splice(idx, 1);
        else activeFilters[key].push(value);
    } else {
        if (idx > -1 && activeFilters[key].length === 1) {
            activeFilters[key] = [];
        } else {
            activeFilters[key] = [value];
        }
    }
    saveFiltersState();
    updateUI();
}

function clearSlicer(key) {
    key = mapFilterKey(key);
    if (!Array.isArray(activeFilters[key])) activeFilters[key] = [];
    else activeFilters[key] = [];
    activeMultiSelect[key] = false;
    const btnMulti = document.querySelector(`#slicer-${key} .btn-multi`);
    if (btnMulti) btnMulti.classList.remove('active');
    saveFiltersState();
    updateUI();
}

function resetAllFilters() {
    Object.keys(activeFilters).forEach(key => {
        activeFilters[key] = [];
        activeMultiSelect[key] = false;
    });
    saveFiltersState();
    updateUI();
}

// --- UI ---
function sortTxList(list) {
    list.sort((a,b) => {
        let vA, vB;
        if (sortConfig.key === 'month') {
            const rA = getReferenceMonth(a.date, a.payment), rB = getReferenceMonth(b.date, b.payment);
            vA = rA.year * 100 + rA.month; vB = rB.year * 100 + rB.month;
        } else if (sortConfig.key === 'amount') {
            vA = parseFloat(a.amount); vB = parseFloat(b.amount);
        } else if (sortConfig.key === 'vezes') {
            vA = a.vezes || 1; vB = b.vezes || 1;
        } else if (sortConfig.key === 'paymentDate') {
            vA = a.paymentDate || '0000-00-00'; vB = b.paymentDate || '0000-00-00';
        } else {
            vA = (a[sortConfig.key] || '').toString().toLowerCase();
            vB = (b[sortConfig.key] || '').toString().toLowerCase();
        }
        return sortConfig.direction === 'asc' ? (vA > vB ? 1 : -1) : (vA < vB ? 1 : -1);
    });
    return list;
}

function buildTxRow(t) {
    const amt = parseFloat(t.amount);
    const ref = getReferenceMonth(t.date, t.payment);
    const payCfg = findPaymentCfg(t.payment);

    const tr = document.createElement('tr');
    if (t.status === 'Pago') tr.classList.add('row-pago');

    if (editingId === t.id) {
        tr.classList.add('editing-row');
        tr.innerHTML = `
            <td><input type="date" value="${t.date}" id="edit-date-${t.id}"></td>
            <td>
                <select id="edit-pay-${t.id}">
                    ${(t.type === 'income' ? (configs.paymentIncome || []) : (configs.payment || [])).map(p => `<option value="${p.name}" ${p.name === t.payment ? 'selected' : ''}>${p.name}</option>`).join('')}
                </select>
            </td>
            <td><input type="text" value="${ref.name}" readonly style="background:var(--bg-input);opacity:.6"></td>
            <td><input type="text" value="${t.description}" id="edit-desc-${t.id}"></td>
            <td><input type="number" value="${t.vezes > 0 ? t.vezes : 1}" id="edit-vezes-${t.id}" min="1"></td>
            <td><input type="number" step="0.01" value="${t.amount}" id="edit-amt-${t.id}"></td>
            <td>
                <select id="edit-cat-${t.id}" ${t.type === 'income' ? 'disabled' : ''}>
                    ${configs.category.map(c => `<option value="${c}" ${c === t.category ? 'selected' : ''}>${c}</option>`).join('')}
                </select>
            </td>
            <td>
                <select id="edit-user-${t.id}">
                    ${configs.user.map(u => `<option value="${u}" ${u === t.user ? 'selected' : ''}>${u}</option>`).join('')}
                </select>
            </td>
            <td>
                <select id="edit-status-${t.id}" onchange="document.getElementById('edit-pdate-${t.id}').disabled = (this.value !== 'Pago')">
                    ${configs.status.map(s => `<option value="${s}" ${s === t.status ? 'selected' : ''}>${s}</option>`).join('')}
                </select>
            </td>
            <td><input type="date" value="${t.paymentDate || ''}" id="edit-pdate-${t.id}" ${t.status !== 'Pago' ? 'disabled' : ''}></td>
            <td class="actions-cell">
                <button class="btn-action btn-save" onclick="saveInlineEdit('${t.id}')" title="Salvar">💾</button>
                <button class="btn-action btn-cancel" onclick="cancelEdit()" title="Cancelar">❌</button>
            </td>
        `;
    } else {
        const dateObj = new Date(t.date + 'T00:00:00');
        const dateFormatted = dateObj.toLocaleDateString('pt-BR');
        const dayOfWeek = dayNames[dateObj.getDay()];

        tr.innerHTML = `
            <td>${dateFormatted} (${dayOfWeek})</td>
            <td><span class="payment-badge" style="background:${payCfg.color}">${t.payment}</span></td>
            <td>${ref.name}</td>
            <td>${t.description}</td>
            <td>${t.vezes > 0 ? t.vezes : '-'}</td>
            <td class="${t.type === 'income' ? 'text-income' : 'text-expense'}">${t.type === 'expense' ? '-' : ''} ${formatCurrency(amt)}</td>
            <td>${t.category}</td>
            <td>${t.user}</td>
            <td><span class="status-badge ${t.status === 'Pago' ? 'status-pago' : 'status-pendente'}">${t.status}</span></td>
            <td>${t.paymentDate ? new Date(t.paymentDate + 'T00:00:00').toLocaleDateString('pt-BR') : '-'}</td>
            <td class="actions-cell">
                <button class="btn-action btn-toggle" onclick="toggleStatus('${t.id}')" title="Alterar Status">✅</button>
                <button class="btn-action btn-edit" onclick="editTransaction('${t.id}')" title="Editar">✏️</button>
                <button class="btn-action btn-delete" onclick="removeTransaction('${t.id}')" title="${t.status === 'Pago' ? 'Excluir' : 'Só é possível excluir lançamentos pagos'}" ${t.status === 'Pago' ? '' : 'disabled'}>🗑️</button>
            </td>
        `;
    }
    return tr;
}

function updateUI() {
    if (transactionList) transactionList.innerHTML = '';
    if (transactionListIncome) transactionListIncome.innerHTML = '';
    let expense = 0;

    // Filtros compartilhados (tipo ignorado: cada aba filtra pelo seu tipo fixo)
    // payment (Tipo Despesa) só na aba Despesas, paymentIncome (Tipo Receita) só na aba Receitas
    // O Usuário tem filtro separado por aba: 'user' nas Despesas, 'userIncome' na Receitas
    // Na Receitas a Categoria é travada em Renda, então o filtro de categoria dela é ignorado
    const filteredBase = transactions.filter(t => {
        const ref = getReferenceMonth(t.date, t.payment);
        const tYear = ref.year.toString();
        const tMonth = ref.name;
        const tDay = new Date(t.date + 'T00:00:00').getDate().toString();

        const match = (k, v) => !activeFilters[k] || activeFilters[k].length === 0 || activeFilters[k].includes(v);
        return match('year', tYear) && match('month', tMonth) && match('day', tDay) &&
               match('category', t.category) && match('status', t.status);
    });

    const matchPay = (v) => !activeFilters.payment || activeFilters.payment.length === 0 || activeFilters.payment.includes(v);
    const matchPayInc = (v) => !activeFilters.paymentIncome || activeFilters.paymentIncome.length === 0 || activeFilters.paymentIncome.includes(v);
    const matchUserExp = (v) => !activeFilters.user || activeFilters.user.length === 0 || activeFilters.user.includes(v);
    const matchUserInc = (v) => !activeFilters.userIncome || activeFilters.userIncome.length === 0 || activeFilters.userIncome.includes(v);
    const filteredExpenses = sortTxList(filteredBase.filter(t => t.type === 'expense' && matchPay(t.payment) && matchUserExp(t.user)));
    const filteredIncome = sortTxList(filteredBase.filter(t => t.type === 'income' && matchPayInc(t.payment) && matchUserInc(t.user)));

    // Income card: receitas pagas - despesas pagas do titular (ignora filtros)
    let incomePaid = 0, expensePaidTitular = 0;
    transactions.forEach(t => {
        const amt = parseFloat(t.amount || 0);
        if (t.type === 'income' && t.status === 'Pago') incomePaid += amt;
        if (t.type === 'expense' && t.status === 'Pago' && t.user === configs.titular) expensePaidTitular += amt;
    });

    let income = 0;
    filteredExpenses.forEach(t => {
        expense += parseFloat(t.amount);
        if (transactionList) transactionList.appendChild(buildTxRow(t));
    });
    filteredIncome.forEach(t => {
        income += parseFloat(t.amount);
        if (transactionListIncome) transactionListIncome.appendChild(buildTxRow(t));
    });

    // Total filtrado no header (entre Despesas e limpar filtros): segue a aba ativa
    const isIncomeTab = document.getElementById('content-income')?.classList.contains('active');
    const filterLabel = document.getElementById('filter-total-label');
    const filterValue = document.getElementById('filter-total-value');
    if (filterLabel && filterValue) {
        if (isIncomeTab) {
            filterLabel.textContent = `Receitas filtradas (${filteredIncome.length})`;
            filterValue.textContent = formatCurrency(income);
        } else {
            filterLabel.textContent = `Despesas filtradas (${filteredExpenses.length})`;
            filterValue.textContent = formatCurrency(expense);
        }
    }

    const incomeDisplay = incomePaid - expensePaidTitular;
    if (totalIncome) totalIncome.innerText = formatCurrency(incomeDisplay < 0 ? 0 : incomeDisplay);
    if (totalExpense) totalExpense.innerText = formatCurrency(expense);
    if (totalBalance) totalBalance.innerText = formatCurrency(incomeDisplay);

    renderSlicers();
    document.querySelectorAll('[data-sort]').forEach(th => {
        th.classList.toggle('sort-asc', sortConfig.key === th.dataset.sort && sortConfig.direction === 'asc');
        th.classList.toggle('sort-desc', sortConfig.key === th.dataset.sort && sortConfig.direction === 'desc');
    });
}

// --- CONFIGS ---
function sortConfigLists() {
    ['user', 'category', 'descriptions'].forEach(key => {
        if (Array.isArray(configs[key])) {
            configs[key].sort((a, b) => String(a).localeCompare(String(b), 'pt-BR', { sensitivity: 'base' }));
        }
    });
}

function populateSelects() {
    sortConfigLists();
    const fill = (el, list, addEmpty = false) => {
        if (!el) return;
        el.innerHTML = '';
        if (addEmpty) {
            const emptyOpt = document.createElement('option');
            emptyOpt.value = '';
            emptyOpt.textContent = 'Selecione...';
            el.appendChild(emptyOpt);
        }
        list.forEach(v => {
            const o = document.createElement('option');
            if (typeof v === 'object' && v.value) {
                o.value = v.value;
                o.textContent = v.name;
            } else {
                o.value = o.textContent = (typeof v === 'object' ? v.name : v);
            }
            el.appendChild(o);
        });
    };
    fill(selectCategory, configs.category);
    fill(selectUser, configs.user);
    if (configs.titular) selectUser.value = configs.titular;
    fill(selectPayment, configs.payment);
    fill(selectStatus, configs.status);
    // Aba Receitas: selects desabilitados (travados em Renda + titular)
    fill(selectCategoryIncome, configs.category);
    fill(selectUserIncome, configs.user);
    if (selectCategoryIncome) {
        selectCategoryIncome.value = 'Renda';
        selectCategoryIncome.disabled = true;
    }
    if (selectUserIncome) {
        if (configs.titular) selectUserIncome.value = configs.titular;
    }
    fill(selectPaymentIncome, configs.paymentIncome);
    fill(selectStatusIncome, configs.status);
    
    renderTitularOptions();
    
    renderSettingsList('category', 'list-categories');
    renderSettingsList('user', 'list-users');
    renderSettingsList('payment', 'list-payments');
    renderSettingsList('paymentIncome', 'list-payments-income');
    renderSettingsList('status', 'list-status');
    renderSettingsList('descriptions', 'list-descriptions');

    // Sincroniza Data Pagto com o Sta atual (ex: já vem Pago mas o campo nascia desabilitado)
    togglePaymentDateInput('');
    togglePaymentDateInput('-income');
}

function renderTitularOptions() {
    const current = document.getElementById('titular-current');
    const box = document.getElementById('titular-options');
    if (!current || !box) return;
    current.textContent = configs.titular || 'Selecione...';
    box.innerHTML = '';
    (configs.user || []).forEach(u => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isCurrent = u === configs.titular;
        btn.className = 'titular-option' + (isCurrent ? ' selected' : '');
        btn.textContent = isCurrent ? `✓ ${u}` : u;
        btn.onclick = () => {
            setTitular(u);
            box.style.display = 'none';
        };
        box.appendChild(btn);
    });
}

function toggleTitularOptions() {
    const box = document.getElementById('titular-options');
    if (box) box.style.display = box.style.display === 'block' ? 'none' : 'block';
}

function renderSettingsList(type, id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = '';
    (configs[type] || []).forEach(v => {
        const li = document.createElement('li');
        const name = typeof v === 'object' ? v.name : v;

        if (type === 'user') {
            const contact = document.createElement('input');
            contact.type = 'text';
            contact.className = 'user-contact-input';
            contact.value = (configs.userContacts && configs.userContacts[name]) || '';
            contact.placeholder = 'Contato WhatsApp';
            contact.onchange = () => {
                if (!configs.userContacts || typeof configs.userContacts !== 'object') configs.userContacts = {};
                configs.userContacts[name] = contact.value.trim();
                saveToServer();
            };
            li.innerHTML = '<span class="user-name"></span>';
            li.querySelector('.user-name').textContent = name;
            li.appendChild(contact);
            const remove = document.createElement('span');
            remove.className = 'btn-remove-config';
            remove.textContent = '×';
            remove.onclick = (ev) => { ev.stopPropagation(); removeConfig('user', name); };
            li.appendChild(remove);
        } else if (type === 'payment' || type === 'paymentIncome') {
            const tag = v.avista ? 'À vista' : `Fecha ${closingDayOf(v)} · Vence ${dueDayOf(v)}`;
            li.innerHTML = `
                <div class="payment-info">
                    <span class="payment-color-dot" style="background: ${v.color || '#ccc'}"></span>
                    <span class="payment-name">${name}</span>
                    <span class="payment-day">${tag}</span>
                </div>
                <span class="btn-remove-config" onclick="event.stopPropagation(); removeConfig('${type}', '${name}')">×</span>
            `;
            li.onclick = () => openPaymentEdit(name, type);
        } else {
            li.innerHTML = `<span>${name}</span> <span class="btn-remove-config" onclick="removeConfig('${type}', '${name}')">×</span>`;
        }
        el.appendChild(li);
    });
}

function addConfig(type, id, contactId) {
    const val = document.getElementById(id).value.trim();
    if (val && !configs[type].includes(val)) {
        configs[type].push(val);
        if (type === 'user') {
            if (!configs.userContacts || typeof configs.userContacts !== 'object' || Array.isArray(configs.userContacts)) configs.userContacts = {};
            const contactEl = contactId ? document.getElementById(contactId) : null;
            configs.userContacts[val] = contactEl ? contactEl.value.trim() : '';
            if (contactEl) contactEl.value = '';
        }
        sortConfigLists();
        saveToServer(); populateSelects(); updateUI();
        document.getElementById(id).value = '';
    }
}

function addPaymentConfig(kind, inputId) {
    kind = kind || 'payment';
    inputId = inputId || 'new-payment';
    if (!Array.isArray(configs[kind])) configs[kind] = [];
    const val = document.getElementById(inputId).value.trim();
    if (val && !configs[kind].some(p => p.name === val)) {
        const av = /^(dinheiro|pix)$/i.test(val);
        configs[kind].push({ name: val, closingDay: 1, dueDay: 1, avista: av, color: '#4a90e2' });
        saveToServer(); populateSelects(); updateUI();
        document.getElementById(inputId).value = '';
    }
}

function removeConfig(type, name) {
    if (type === 'payment' || type === 'paymentIncome') configs[type] = (configs[type] || []).filter(p => p.name !== name);
    else configs[type] = configs[type].filter(v => v !== name);
    if (type === 'user' && configs.userContacts) delete configs.userContacts[name];
    saveToServer(); populateSelects(); updateUI();
}

// --- TRANSACTIONS ---
function toggleStatus(id) {
    const t = transactions.find(x => x.id === id);
    if (t) { 
        t.status = t.status === 'Pago' ? 'Pendente' : 'Pago'; 
        if (t.status === 'Pago' && !t.paymentDate) {
            t.paymentDate = new Date().toLocaleDateString('en-CA');
        } else if (t.status === 'Pendente') {
            t.paymentDate = '';
        }
        saveToServer(); 
    updateUI();
    setupDescAutocomplete();
}
}

function removeTransaction(id) {
    const tx = transactions.find(x => x.id === id);
    if (!tx || tx.status !== 'Pago') {
        alert('Só é possível excluir lançamentos com status Pago.');
        return;
    }
    transactions = transactions.filter(x => x.id !== id);
    saveToServer(); updateUI();
}

function editTransaction(id) {
    editingId = id;
    updateUI();
}

function cancelEdit() {
    editingId = null;
    updateUI();
}

function saveInlineEdit(id) {
    const idx = transactions.findIndex(x => x.id === id);
    if (idx === -1) return;

    const oldTx = transactions[idx];
    const oldVezes = oldTx.vezes || 1;
    const newVezes = Math.max(parseInt(document.getElementById(`edit-vezes-${id}`).value) || 1, 1);
    const baseDesc = document.getElementById(`edit-desc-${id}`).value;

    // Caso especial: reduzir para 1 parcela
    if (newVezes === 1 && oldVezes > 1 && parseInstallment(oldTx.description)) {
        const p = parseInstallment(oldTx.description);
        const siblings = transactions.filter(t => {
            const sp = parseInstallment(t.description);
            return sp && sp.base === p.base && sp.total === oldVezes &&
                   parseFloat(t.amount) === parseFloat(oldTx.amount) &&
                   t.category === oldTx.category &&
                   t.user === oldTx.user;
        });
        const survivor = siblings.find(t => {
            const sp = parseInstallment(t.description);
            return sp && sp.current === 1;
        });
        siblings.forEach(t => {
            if (t !== survivor) {
                const i = transactions.indexOf(t);
                if (i !== -1) transactions.splice(i, 1);
            }
        });
        if (survivor) {
            survivor.date = document.getElementById(`edit-date-${id}`).value;
            survivor.description = baseDesc;
            survivor.category = document.getElementById(`edit-cat-${id}`).value;
            survivor.amount = document.getElementById(`edit-amt-${id}`).value;
            survivor.type = survivor.type || oldTx.type;
            survivor.payment = document.getElementById(`edit-pay-${id}`).value;
            survivor.user = document.getElementById(`edit-user-${id}`).value;
            survivor.status = document.getElementById(`edit-status-${id}`).value;
            survivor.paymentDate = document.getElementById(`edit-pdate-${id}`).value;
            survivor.vezes = 1;
            const p2 = parseInstallment(survivor.description);
            if (p2) survivor.description = p2.base;
        }
        editingId = null;
        saveToServer();
        updateUI();
        return;
    }

    // Lida com mudança de parcelas ANTES de construir newTx
    if (newVezes !== oldVezes) {
        console.log('saveInlineEdit: vezes mudou', { old: oldVezes, new: newVezes });
        const parsed = parseInstallment(oldTx.description);
        console.log('saveInlineEdit: parsed', parsed);
        if (parsed) {
            const base = parsed.base;
            const siblings = transactions
                .map((t, i) => ({ t, i }))
                .filter(({ t }) => {
                    const p = parseInstallment(t.description);
                    return p && p.base === base &&
                           parseFloat(t.amount) === parseFloat(oldTx.amount) &&
                           t.category === oldTx.category &&
                           t.user === oldTx.user;
                })
                .sort((a, b) => parseInstallment(a.t.description).current - parseInstallment(b.t.description).current);

            console.log('saveInlineEdit: siblings encontrados', siblings.length);

            if (newVezes > oldVezes) {
                const lastSibling = siblings[siblings.length - 1];
                const lastDate = lastSibling ? lastSibling.t.date : oldTx.date;
                const maxCurrent = lastSibling ? parseInstallment(lastSibling.t.description).current : 0;

                console.log('saveInlineEdit: aumentando parcelas', { oldTotal: oldVezes, newVezes, maxCurrent, lastDate });

                for (let i = maxCurrent + 1; i <= newVezes; i++) {
                    transactions.push({
                        id: (Date.now() + i).toString(),
                        description: makeInstallmentDesc(base, i, newVezes, oldTx.amount),
                        desc2: oldTx.desc2 || '',
                        amount: oldTx.amount,
                        category: oldTx.category,
                        date: addMonths(lastDate, i - maxCurrent),
                        payment: oldTx.payment,
                        user: oldTx.user,
                        status: 'Pendente',
                        type: oldTx.type,
                        paymentDate: '',
                        vezes: newVezes
                    });
                }
                siblings.forEach(({ t }) => {
                    const p = parseInstallment(t.description);
                    t.description = makeInstallmentDesc(p.base, p.current, newVezes, t.amount);
                    t.vezes = newVezes;
                });
            } else {
                console.log('saveInlineEdit: reduzindo parcelas', { oldTotal: oldVezes, newVezes });
                siblings.forEach(({ t }) => {
                    const p = parseInstallment(t.description);
                    if (p.current <= newVezes) {
                        t.description = newVezes > 1 ? makeInstallmentDesc(p.base, p.current, newVezes, t.amount) : p.base;
                        t.vezes = newVezes;
                    }
                });
                siblings
                    .filter(({ t }) => parseInstallment(t.description).current > newVezes)
                    .map(({ i }) => i)
                    .sort((a, b) => b - a)
                    .forEach(removeIdx => transactions.splice(removeIdx, 1));
            }
        } else if (newVezes > oldVezes) {
            // Converter transação única em parcelas
            const base = oldTx.description;
            for (let i = 2; i <= newVezes; i++) {
                transactions.push({
                    id: (Date.now() + i).toString(),
                    description: makeInstallmentDesc(base, i, newVezes, oldTx.amount),
                    desc2: oldTx.desc2 || '',
                    amount: oldTx.amount,
                    category: oldTx.category,
                    date: addMonths(oldTx.date, i - 1),
                    payment: oldTx.payment,
                    user: oldTx.user,
                    status: 'Pendente',
                    type: oldTx.type,
                    paymentDate: '',
                    vezes: newVezes
                });
            }
        }
    }

    const currentIdx = transactions.findIndex(t => t.id === id);
    if (currentIdx === -1) {
        editingId = null;
        saveToServer();
        updateUI();
        return;
    }

    const newTx = {
        ...transactions[currentIdx],
        date: document.getElementById(`edit-date-${id}`).value,
        description: baseDesc,
        category: document.getElementById(`edit-cat-${id}`).value,
        amount: document.getElementById(`edit-amt-${id}`).value,
        type: transactions[currentIdx].type,
        payment: document.getElementById(`edit-pay-${id}`).value,
        user: document.getElementById(`edit-user-${id}`).value,
        status: document.getElementById(`edit-status-${id}`).value,
        paymentDate: document.getElementById(`edit-pdate-${id}`).value,
        vezes: newVezes
    };

    if (!newTx.description || !newTx.amount || !newTx.date) return;

    // Se mudou parcelas, corrigir o sufixo da descrição
    if (newVezes !== oldVezes) {
        const p = parseInstallment(newTx.description);
        if (p) {
            const base = p.base.replace(/ \(\d+\/\d+\)(?: \(R\$[ \u00A0][\d.,]+\))?$/, '');
            newTx.description = newVezes > 1
                ? makeInstallmentDesc(base, p.current, newVezes, newTx.amount)
                : base;
        } else if (newVezes > 1) {
            const cleaned = newTx.description.replace(/ \(\d+\/\d+\)(?: \(R\$[ \u00A0][\d.,]+\))?$/, '');
            newTx.description = makeInstallmentDesc(cleaned, 1, newVezes, newTx.amount);
        }
    }

    transactions[currentIdx] = newTx;

    // Propagar campos comuns para todos os irmãos
    const parsedOldDesc = parseInstallment(oldTx.description);
    if (parsedOldDesc) {
        const newParsed = parseInstallment(newTx.description);
        const newBase = (newParsed ? newParsed.base : newTx.description).replace(/ \(\d+\/\d+\)(?: \(R\$[ \u00A0][\d.,]+\))?$/, '');
        const oldBase = parsedOldDesc.base.replace(/ \(\d+\/\d+\)(?: \(R\$[ \u00A0][\d.,]+\))?$/, '');
        transactions.forEach(t => {
            if (t.id === id) return;
            const sp = parseInstallment(t.description);
            const spBase = sp ? sp.base.replace(/ \(\d+\/\d+\)(?: \(R\$[ \u00A0][\d.,]+\))?$/, '') : '';
            if (sp && spBase === oldBase &&
                sp.total === newVezes &&
                parseFloat(t.amount) === parseFloat(oldTx.amount) &&
                t.category === oldTx.category &&
                t.user === oldTx.user) {
                t.category = newTx.category;
                t.amount = newTx.amount;
                t.type = newTx.type;
                t.payment = newTx.payment;
                t.user = newTx.user;
                t.desc2 = newTx.desc2;
                t.description = makeInstallmentDesc(newBase, sp.current, newVezes, newTx.amount);
                if (newParsed) {
                    t.date = addMonths(newTx.date, sp.current - newParsed.current);
                }
            }
        });
    }

    editingId = null;
    saveToServer();
    updateUI();
}

// --- PAYMENTS EDIT (Tipo Despesa + Tipo Receita) ---
let currentPay = null;
let currentPayKind = 'payment';
function openPaymentEdit(n, kind) {
    kind = kind || 'payment';
    const list = configs[kind] || [];
    const p = list.find(x => x.name === n);
    if (!p) return;
    currentPay = n;
    currentPayKind = kind;
    if (kind === 'paymentIncome') {
        document.getElementById('edit-payment-income-panel').style.display = 'block';
        document.getElementById('edit-pay-income-day').value = closingDayOf(p);
        document.getElementById('edit-pay-income-due').value = dueDayOf(p);
        document.getElementById('edit-pay-income-avista').checked = !!p.avista;
        document.getElementById('edit-pay-income-color').value = p.color;
    } else {
        document.getElementById('edit-payment-panel').style.display = 'block';
        document.getElementById('edit-pay-day').value = closingDayOf(p);
        document.getElementById('edit-pay-due').value = dueDayOf(p);
        document.getElementById('edit-pay-avista').checked = !!p.avista;
        document.getElementById('edit-pay-color').value = p.color;
    }
}
function closePaymentEdit() { document.getElementById('edit-payment-panel').style.display = 'none'; }
function savePaymentEdit() {
    const p = (configs[currentPayKind] || []).find(x => x.name === currentPay);
    if (p) {
        const av = document.getElementById('edit-pay-avista').checked;
        p.closingDay = Math.min(Math.max(parseInt(document.getElementById('edit-pay-day').value) || 1, 1), 31);
        p.dueDay = Math.min(Math.max(parseInt(document.getElementById('edit-pay-due').value) || p.dueDay || p.closingDay, 1), 31);
        p.avista = av;
        delete p.startDay;
        saveToServer(); populateSelects(); updateUI(); closePaymentEdit();
    }
}
let currentPayIncome = null;
function closePaymentIncomeEdit() { document.getElementById('edit-payment-income-panel').style.display = 'none'; }
function savePaymentIncomeEdit() {
    const list = configs.paymentIncome || [];
    // Reusa currentPay/currentPayKind quando aberto via openPaymentEdit com kind paymentIncome
    const name = (currentPayKind === 'paymentIncome') ? currentPay : currentPayIncome;
    const p = list.find(x => x.name === name);
    if (p) {
        const av = document.getElementById('edit-pay-income-avista').checked;
        p.closingDay = Math.min(Math.max(parseInt(document.getElementById('edit-pay-income-day').value) || 1, 1), 31);
        p.dueDay = Math.min(Math.max(parseInt(document.getElementById('edit-pay-income-due').value) || p.dueDay || p.closingDay, 1), 31);
        p.avista = av;
        delete p.startDay;
        saveToServer(); populateSelects(); updateUI(); closePaymentIncomeEdit();
    }
}

// --- EVENTS ---
// Menu de ações rápidas (botões recolhidos no cabeçalho)
const actionsPanel = document.getElementById('actions-panel');
function lockPageScroll(locked) {
  document.body.classList.toggle('modal-open', locked);
  document.documentElement.classList.toggle('modal-open', locked);
}
const closeActions = () => { actionsPanel.style.display = 'none'; };
document.getElementById('btn-actions-menu').onclick = (e) => {
  e.stopPropagation();
  actionsPanel.style.display = actionsPanel.style.display === 'block' ? 'none' : 'block';
};
document.getElementById('btn-close-actions').onclick = closeActions;
document.addEventListener('click', (e) => {
  if (actionsPanel.style.display === 'block' && !e.target.closest('.header-actions')) closeActions();
  const titularBox = document.getElementById('titular-options');
  if (titularBox && titularBox.style.display === 'block' && !e.target.closest('.titular-select')) {
    titularBox.style.display = 'none';
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && actionsPanel.style.display === 'block') closeActions();
});
['btn-reset-filters', 'btn-load-db', 'btn-save-db', 'btn-theme', 'btn-settings', 'btn-wa', 'btn-logout'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('click', closeActions);
});

const settingsNavBtns = document.querySelectorAll('.settings-nav-btn');
settingsNavBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    settingsNavBtns.forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.settings-grid .settings-box').forEach(box => {
      box.classList.toggle('active', box.id === btn.dataset.settings);
    });
  });
});

let settingsSizeLocked = false;
function lockSettingsSize() {
  if (settingsSizeLocked) return;
  const panel = document.getElementById('settings-section');
  panel.style.width = `${Math.min(panel.offsetWidth, window.innerWidth - 20)}px`;
  panel.style.height = `${Math.min(panel.offsetHeight, window.innerHeight - 20)}px`;
  settingsSizeLocked = true;
}
btnSettings.onclick = () => {
  settingsOverlay.style.display = 'flex';
  lockPageScroll(true);
  lockSettingsSize();
};
btnCloseSettings.onclick = () => { settingsOverlay.style.display = 'none'; lockPageScroll(false); };
document.getElementById('btn-reset-filters').onclick = resetAllFilters;

// Deslogar: limpa o token e volta para a tela de login
const btnLogout = document.getElementById('btn-logout');
if (btnLogout) btnLogout.onclick = () => {
    localStorage.removeItem('fin_token');
    window.location.href = 'login.html';
};
settingsOverlay.onclick = (e) => { if (e.target === settingsOverlay) { settingsOverlay.style.display = 'none'; lockPageScroll(false); } };

const waOverlay = document.getElementById('wa-overlay');
const waStatusText = document.getElementById('wa-status-text');
const waQrImg = document.getElementById('wa-qr');
let waPollTimer = null;

function stopWaPolling() {
  if (waPollTimer) { clearInterval(waPollTimer); waPollTimer = null; }
}

function startWaPolling() {
  stopWaPolling();
  waPollTimer = setInterval(refreshWaStatus, 2500);
}

async function refreshWaStatus() {
  try {
    const res = await fetch('/api/wa/status', { headers: authHeaders() });
    if (res.status === 401) { logoutForced(); return; }
    const data = await res.json();
    const labels = {
      connected: 'WhatsApp conectado. Já pode enviar cobranças.',
      qr: 'Escaneie o QR Code com o celular do titular.',
      connecting: 'Conectando...',
      disconnected: 'Desconectado. Clique em Conectar.'
    };
    let text = labels[data.status] || 'Verificando conexão...';
    if (data.error && data.status !== 'connected' && data.status !== 'qr') text = data.error;
    waStatusText.textContent = text;
    if (data.qr && data.status === 'qr') {
      waQrImg.src = data.qr;
      waQrImg.style.display = 'block';
    } else {
      waQrImg.style.display = 'none';
    }
    if (data.status === 'connected' || data.status === 'disconnected') stopWaPolling();
  } catch (err) {
    waStatusText.textContent = 'Não foi possível consultar o status.';
    stopWaPolling();
  }
}

function closeWa() {
  waOverlay.style.display = 'none';
  lockPageScroll(false);
  stopWaPolling();
}

document.getElementById('btn-wa').onclick = () => {
  closeActions();
  waOverlay.style.display = 'flex';
  lockPageScroll(true);
  startWaPolling();
  refreshWaStatus();
};
document.getElementById('btn-close-wa').onclick = closeWa;
waOverlay.onclick = (e) => { if (e.target === waOverlay) closeWa(); };
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && waOverlay.style.display === 'flex') closeWa();
});
document.getElementById('btn-wa-connect').onclick = async () => {
  waStatusText.textContent = 'Conectando...';
  startWaPolling();
  try {
    const res = await fetch('/api/wa/connect', { method: 'POST', headers: authHeaders() });
    if (res.status === 401) { logoutForced(); return; }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      waStatusText.textContent = data.error || 'Falha ao conectar.';
      stopWaPolling();
      return;
    }
    await refreshWaStatus();
  } catch (err) {
    waStatusText.textContent = 'Falha ao conectar.';
    stopWaPolling();
  }
};
document.getElementById('btn-wa-cancel').onclick = async () => {
  try {
    await fetch('/api/wa/cancel', { method: 'POST', headers: authHeaders() });
  } catch (err) {}
  waStatusText.textContent = 'Conexão cancelada.';
  waQrImg.style.display = 'none';
  stopWaPolling();
};
document.getElementById('btn-wa-reset').onclick = async () => {
  try {
    await fetch('/api/wa/reset', { method: 'POST', headers: authHeaders() });
  } catch (err) {}
  waStatusText.textContent = 'Sessão apagada. Clique em Conectar para gerar um novo QR.';
  waQrImg.style.display = 'none';
  stopWaPolling();
};
btnSaveDb.onclick = () => {
    const blob = new Blob([JSON.stringify({ transactions, configs }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'finance.json'; a.click();
};
btnLoadDb.onclick = () => inputDb.click();
inputDb.onchange = e => {
    const reader = new FileReader();
    reader.onload = x => {
        const d = JSON.parse(x.target.result);
        transactions = d.transactions || [];
        // Usar merge para preservar o titular se ele já estiver definido localmente
        configs = { ...configs, ...(d.configs || {}) };
        if (!configs.userContacts || typeof configs.userContacts !== 'object' || Array.isArray(configs.userContacts)) configs.userContacts = {};
        (configs.user || []).forEach(u => {
            if (!(u in configs.userContacts)) configs.userContacts[u] = '';
        });
        configs.payment = migratePayments(configs.payment);
        configs.paymentIncome = migratePayments(configs.paymentIncome);
        sortConfigLists();
        saveToServer(); populateSelects(); updateUI();
    };
    reader.readAsText(e.target.files[0]);
};

document.querySelectorAll('[data-sort]').forEach(th => {
    th.onclick = () => {
        if (sortConfig.key === th.dataset.sort) sortConfig.direction = sortConfig.direction === 'asc' ? 'desc' : 'asc';
        else { sortConfig.key = th.dataset.sort; sortConfig.direction = 'asc'; }
        updateUI();
    };
});

function addTransactionFromForm(suffix, fixedType) {
    const descEl = document.getElementById('description' + suffix);
    const amountEl = document.getElementById('amount' + suffix);
    const dateEl = document.getElementById('date' + suffix);
    const statusEl = document.getElementById('status' + suffix);
    const payDateEl = document.getElementById('payment-date' + suffix);
    // Limpa erros anteriores deste formulário
    [descEl, amountEl, dateEl, payDateEl].forEach(el => el && el.classList.remove('input-error'));

    const baseDescription = descEl.value.trim();
    const amount = amountEl.value;
    const baseDate = dateEl.value;
    const qtde = Math.max(parseInt(document.getElementById('vezes' + suffix).value) || 1, 1);

    // Borda vermelha nos vazios ao clicar em Add
    let missing = false;
    if (!baseDescription) { descEl.classList.add('input-error'); missing = true; }
    if (!amount) { amountEl.classList.add('input-error'); missing = true; }
    if (!baseDate) { dateEl.classList.add('input-error'); missing = true; }
    // Sta Pago exige Data Pagto
    if (statusEl && statusEl.value === 'Pago' && payDateEl && !payDateEl.value) {
        payDateEl.classList.add('input-error');
        missing = true;
    }
    if (missing) return;

    for (let i = 1; i <= qtde; i++) {
        const d = {
            id: (Date.now() + i).toString() + (suffix || ''),
            description: qtde > 1 ? makeInstallmentDesc(baseDescription, i, qtde, amount) : baseDescription,
            amount: amount,
            category: document.getElementById('category' + suffix).value,
            date: qtde > 1 ? addMonths(baseDate, i - 1) : baseDate,
            payment: document.getElementById('payment' + suffix).value,
            user: document.getElementById('user' + suffix).value,
            status: document.getElementById('status' + suffix).value,
            type: fixedType,
            paymentDate: i === 1 && payDateEl ? payDateEl.value : '',
            vezes: qtde
        };
        transactions.push(d);
    }

    saveToServer();
    updateUI();

    document.getElementById('description' + suffix).value = '';
    document.getElementById('amount' + suffix).value = '';
    document.getElementById('date' + suffix).value = '';
    document.getElementById('vezes' + suffix).value = '1';
    const pdEl = document.getElementById('payment-date' + suffix);
    if (pdEl) pdEl.value = '';
    togglePaymentDateInput(suffix);
    const mdEl = document.getElementById('month-display' + suffix);
    if (mdEl) mdEl.value = '';
}

if (btnAddInline) btnAddInline.onclick = () => addTransactionFromForm('', 'expense');
if (btnAddIncome) btnAddIncome.onclick = () => addTransactionFromForm('-income', 'income');

function switchTab(tab) {
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(content => content.classList.remove('active'));

    document.getElementById(`tab-${tab}`).classList.add('active');
    document.getElementById(`content-${tab}`).classList.add('active');

    const globalFilters = document.getElementById('global-filters');
    if (globalFilters) globalFilters.style.display = (tab === 'summary' || tab === 'debts') ? 'none' : 'flex';

    // Total filtrado do header só faz sentido onde há slicers (Receitas/Despesas)
    const filterTotal = document.getElementById('filter-total');
    if (filterTotal) filterTotal.style.visibility = (tab === 'summary' || tab === 'debts') ? 'hidden' : 'visible';
    if (tab !== 'summary') updateUI();

    // Slicers de tipo: só o relevante por aba (Categoria e Usuário valem para ambas)
    const slicerPay = document.getElementById('slicer-payment');
    const slicerPayInc = document.getElementById('slicer-paymentIncome');
    if (slicerPay) slicerPay.style.display = (tab === 'income') ? 'none' : '';
    if (slicerPayInc) slicerPayInc.style.display = (tab === 'transactions') ? 'none' : '';

    // Na aba Receitas, Categoria fica desabilitada (travada em Renda); Usuário livre (pix próprio ou de terceiros)
    const slicerCat = document.getElementById('slicer-category');
    [[slicerCat, tab === 'income']].forEach(([el, off]) => {
        if (!el) return;
        el.classList.toggle('slicer-disabled', !!off);
    });
    // Coloca o titular como padrão no Usuário da receita, sem travar (pode trocar para quem mandou o pix)
    const catInc = document.getElementById('category-income');
    const userInc = document.getElementById('user-income');
    if (catInc) { if (!catInc.value || catInc.value !== 'Renda') { if ([...catInc.options].some(o => o.value === 'Renda')) catInc.value = 'Renda'; } catInc.disabled = true; }
    if (userInc && !userInc.value && configs.titular && [...userInc.options].some(o => o.value === configs.titular)) userInc.value = configs.titular;

    if (tab === 'summary') renderSummary();
    if (tab === 'debts') renderDebtCenter();
}

function fmtDebtDate(s) {
    return s ? new Date(s + 'T00:00:00').toLocaleDateString('pt-BR') : '-';
}

function daysUntilDebt(s) {
    if (!s) return null;
    const due = new Date(s + 'T00:00:00');
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((due - today) / 86400000);
}

function getDebtRecords() {
    const names = new Set([...(configs.user || []), ...transactions.map(t => t.user).filter(Boolean)]);
    return [...names].map(user => {
        const debts = transactions.filter(t => t.type === 'expense' && t.status === 'Pendente' && t.user === user);
        const debtTotal = debts.reduce((s, t) => s + parseFloat(t.amount || 0), 0);
        const dues = debts.map(t => dueDateStr(t)).filter(Boolean).sort();
        return {
            user,
            debts,
            balance: debtTotal,
            oldestDue: dues[0] || '',
            days: dues.length ? daysUntilDebt(dues[0]) : null
        };
    }).filter(r => r.debts.length > 0);
}

let selectedDebtor = null;
let debtUrgentOnly = false;
const selectedDebtIds = new Set();

function renderDebtKpis(records) {
    const debtors = records.filter(r => r.balance > 0.005);
    const total = debtors.reduce((s, r) => s + r.balance, 0);
    const late = debtors.filter(r => r.days !== null && r.days < 0).length;
    const biggest = debtors.reduce((m, r) => Math.max(m, r.balance), 0);
    document.getElementById('debts-kpis').innerHTML = `
        <div class="extrato-card red"><span>Total a receber</span><p>${formatCurrency(total)}</p></div>
        <div class="extrato-card blue"><span>Pessoas devendo</span><p>${debtors.length}</p></div>
        <div class="extrato-card red"><span>Atrasados</span><p>${late}</p></div>
        <div class="extrato-card in"><span>Maior dívida</span><p>${formatCurrency(biggest)}</p></div>
    `;
}

function debtBadge(r) {
    if (r.days === null) return '';
    if (r.days < 0) return `<span class="debts-badge late">Atrasado ${-r.days}d</span>`;
    if (r.days <= 3) return `<span class="debts-badge soon">${r.days === 0 ? 'Vence hoje' : 'Vence em ' + r.days + 'd'}</span>`;
    return '';
}

function renderDebtPeople(records) {
    const box = document.getElementById('debts-people');
    const term = document.getElementById('debts-search').value.trim().toLowerCase();
    const debtors = records
        .filter(r => r.balance > 0.005)
        .filter(r => !term || r.user.toLowerCase().includes(term))
        .filter(r => !debtUrgentOnly || r.debts.some(isUrgentDebt))
        .sort((a, b) => (a.oldestDue || '9999').localeCompare(b.oldestDue || '9999') || b.balance - a.balance);
    box.innerHTML = '';
    debtors.forEach(r => {
        const card = document.createElement('button');
        card.className = 'debts-person-card' + (selectedDebtor === r.user ? ' selected' : '');
        const extra = [
            debtBadge(r),
            r.user === configs.titular ? '<span class="debts-badge partial">Titular</span>' : ''
        ].join(' ');
        card.innerHTML = `
            <span class="debts-person-name">${r.user}</span>
            <strong class="${r.balance > 0 ? '' : 'ok'}">${formatCurrency(r.balance)}</strong>
            <span class="debts-person-meta">${r.debts.length} pendência(s)${extra ? ' · ' + extra : ''}</span>
        `;
        card.onclick = () => { selectedDebtor = r.user; selectedDebtIds.clear(); renderDebtCenter(); };
        box.appendChild(card);
    });
    if (!debtors.length) box.innerHTML = '<p class="debts-empty">Nenhuma pendência encontrada.</p>';
}

function isUrgentDebt(t) {
    const now = new Date();
    const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const due = dueDateStr(t) || t.date || '';
    const days = daysUntilDebt(due);
    return days !== null && (days <= 3 || due.slice(0, 7) === currentMonth);
}

function getShownDebts(r) {
    if (!debtUrgentOnly) return r.debts;
    return r.debts.filter(isUrgentDebt);
}

function renderDebtDetail(records) {
    const box = document.getElementById('debts-detail');
    const r = records.find(x => x.user === selectedDebtor);
    if (!r) {
        selectedDebtor = null;
        box.innerHTML = '<p class="debts-empty">Selecione uma pessoa para ver as pendências.</p>';
        return;
    }
    const shownDebts = getShownDebts(r);
    const entries = shownDebts.map(t => ({ t, date: dueDateStr(t) || t.date }))
        .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    let running = 0;
    const rows = entries.map(e => {
        const amount = parseFloat(e.t.amount || 0);
        running += amount;
        return `<tr>
            <td><input type="checkbox" class="debts-row-check" data-id="${e.t.id}" ${selectedDebtIds.has(e.t.id) ? 'checked' : ''} /></td>
            <td>${fmtDebtDate(e.date)}</td>
            <td>${e.t.description}</td>
            <td><span class="payment-badge" style="background:${findPaymentCfg(e.t.payment).color}">${e.t.payment || '-'}</span></td>
            <td class="debt">- ${formatCurrency(amount)}</td>
            <td class="debt">${formatCurrency(running)}</td>
        </tr>`;
    }).join('');
    const urgentTotal = shownDebts.reduce((s, t) => s + parseFloat(t.amount || 0), 0);
    const allSelected = shownDebts.length > 0 && shownDebts.every(t => selectedDebtIds.has(t.id));
    const selectedCount = shownDebts.filter(t => selectedDebtIds.has(t.id)).length;
    const shownBalance = debtUrgentOnly ? running : r.balance;
    const note = debtUrgentOnly
        ? `<p class="debts-filter-note">${shownDebts.length} pendência(s) urgente(s) · total: ${formatCurrency(urgentTotal)}</p>`
        : '';
    box.innerHTML = `
        <div class="debts-detail-head">
            <div><h3>${r.user}</h3>${debtBadge(r)}</div>
            <div><span>Saldo em aberto</span> <strong>${formatCurrency(shownBalance)}</strong></div>
        </div>
        ${note}
        <div class="table-container">
        <table class="debts-entry-table">
            <thead><tr><th><input type="checkbox" id="debts-select-all" ${allSelected ? 'checked' : ''} title="Selecionar todas" /></th><th>Data</th><th>Descrição</th><th>Origem</th><th>Valor</th><th>Saldo</th></tr></thead>
            <tbody>${rows || `<tr><td colspan="6" style="text-align:center">${debtUrgentOnly ? 'Nenhuma pendência urgente' : 'Sem movimentação'}</td></tr>`}</tbody>
        </table>
        </div>
        <div class="debts-tools">
            <button id="btn-debt-whatsapp">Enviar WhatsApp</button>
            <button id="btn-debt-copy">${selectedCount ? `Copiar ${selectedCount} selecionada(s)` : 'Copiar cobrança'}</button>
            ${selectedCount ? '<button id="btn-debt-clear-selection">Limpar seleção</button>' : ''}
        </div>
    `;
}

function renderDebtCenter() {
    const records = getDebtRecords();
    renderDebtKpis(records);
    renderDebtPeople(records);
    renderDebtDetail(records);
}

function buildDebtMessage(r) {
    const shown = getShownDebts(r);
    const picked = selectedDebtIds.size ? shown.filter(t => selectedDebtIds.has(t.id)) : shown;
    if (!picked.length) return '';
    const months = new Map();
    picked.forEach(t => {
        const due = dueDateStr(t) || t.date || '';
        const ym = due.slice(0, 7);
        if (!months.has(ym)) months.set(ym, new Map());
        const cards = months.get(ym);
        const key = `${due}|${t.payment || '-'}`;
        if (!cards.has(key)) cards.set(key, { due, payment: t.payment || '-', items: [] });
        cards.get(key).items.push(t);
    });
    const blocks = [...months.keys()].sort().map(ym => {
        const label = `${monthNames[parseInt(ym.slice(5, 7), 10) - 1]}/${ym.slice(0, 4)}`;
        let monthTotal = 0;
        const cards = [...months.get(ym).values()]
            .sort((a, b) => a.due.localeCompare(b.due) || a.payment.localeCompare(b.payment))
            .map(g => {
                const sub = g.items.reduce((s, t) => s + parseFloat(t.amount || 0), 0);
                monthTotal += sub;
                const lines = g.items.map(t => `  • ${t.description}: ${formatCurrency(t.amount)}`).join('\n');
                return `- ${g.payment} — venc. ${fmtDebtDate(g.due)}\n${lines}\n  Subtotal: ${formatCurrency(sub)}`;
            });
        return `${label}\n${cards.join('\n\n')}\n\nTotal ${label}: ${formatCurrency(monthTotal)}`;
    });
    return blocks.join('\n\n');
}

const debtsDetailEl = document.getElementById('debts-detail');
debtsDetailEl.addEventListener('click', (e) => {
    if (e.target.closest('#btn-debt-whatsapp')) {
        const r = getDebtRecords().find(x => x.user === selectedDebtor);
        if (!r) return;
        const msg = buildDebtMessage(r);
        if (!msg) return;
        const phone = (configs.userContacts && configs.userContacts[selectedDebtor]) || '';
        if (!phone) {
            alert(`Cadastre o contato de ${selectedDebtor} em Configurações > Usuários.`);
            return;
        }
        const btn = e.target.closest('#btn-debt-whatsapp');
        const label = btn.textContent;
        btn.textContent = 'Enviando...';
        fetch('/api/wa/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...authHeaders() },
            body: JSON.stringify({ phone, message: msg })
        }).then(async res => {
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data.error || 'Falha ao enviar');
            btn.textContent = 'Enviado!';
        }).catch(err => {
            btn.textContent = 'Erro';
            alert(err.message);
        }).finally(() => {
            setTimeout(() => { btn.textContent = label; }, 2000);
        });
        return;
    }
    if (e.target.closest('#btn-debt-copy')) {
        const r = getDebtRecords().find(x => x.user === selectedDebtor);
        if (!r) return;
        const msg = buildDebtMessage(r);
        if (!msg) return;
        const btn = e.target.closest('#btn-debt-copy');
        const label = btn.textContent;
        const copied = () => { btn.textContent = 'Copiado!'; setTimeout(() => { btn.textContent = label; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(msg).then(copied).catch(() => {});
        } else {
            const ta = document.createElement('textarea');
            ta.value = msg;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); copied(); } catch (err) {}
            document.body.removeChild(ta);
        }
        return;
    }
    if (e.target.closest('#btn-debt-clear-selection')) {
        selectedDebtIds.clear();
        renderDebtDetail(getDebtRecords());
    }
});

debtsDetailEl.addEventListener('change', (e) => {
    const rowCheck = e.target.closest('.debts-row-check');
    if (rowCheck) {
        if (rowCheck.checked) selectedDebtIds.add(rowCheck.dataset.id);
        else selectedDebtIds.delete(rowCheck.dataset.id);
        renderDebtDetail(getDebtRecords());
        return;
    }
    if (e.target.id === 'debts-select-all') {
        const r = getDebtRecords().find(x => x.user === selectedDebtor);
        if (r) getShownDebts(r).forEach(t => {
            if (e.target.checked) selectedDebtIds.add(t.id);
            else selectedDebtIds.delete(t.id);
        });
        renderDebtDetail(getDebtRecords());
        return;
    }
});

document.getElementById('debts-search').addEventListener('input', () => renderDebtPeople(getDebtRecords()));
document.getElementById('debts-only-late').addEventListener('change', (e) => {
    debtUrgentOnly = e.target.checked;
    selectedDebtIds.clear();
    renderDebtCenter();
});

function refKey(ref) { return ref.year * 100 + ref.month; }

function effKey(t) {
    if (!t.date) return 0;
    const ref = getReferenceMonth(t.date, t.payment);
    return ref.month < 0 ? 0 : refKey(ref);
}

function renderSummaryPart(suffix, matchUser) {
    const summaryYearSelect = document.getElementById('summary-year-select');
    const summaryMonthSelect = document.getElementById('summary-month-select');
    const selectedYear = summaryYearSelect.value;
    const selectedMonthIdx = parseInt(summaryMonthSelect.value);
    const selKey = parseInt(selectedYear) * 100 + selectedMonthIdx;

    const elPrev = document.getElementById('sum-prev' + suffix);
    const elIn = document.getElementById('sum-in' + suffix);
    const elOut = document.getElementById('sum-out' + suffix);
    const elCur = document.getElementById('sum-cur' + suffix);
    const signed = (t) => (t.type === 'income' ? 1 : -1) * parseFloat(t.amount || 0);

    let prev = 0;
    transactions.forEach(t => {
        if (!matchUser(t)) return;
        if (effKey(t) < selKey) prev += signed(t);
    });

    let entradas = 0, saidas = 0;
    transactions.forEach(t => {
        if (!matchUser(t)) return;
        if (effKey(t) !== selKey) return;
        const v = parseFloat(t.amount || 0);
        if (t.type === 'income') entradas += v; else saidas += v;
    });
    const cur = prev + entradas - saidas;

    if (elPrev) elPrev.textContent = formatCurrency(prev);
    if (elIn) elIn.textContent = formatCurrency(entradas);
    if (elOut) elOut.textContent = formatCurrency(saidas);
    if (elCur) {
        elCur.textContent = formatCurrency(cur);
        elCur.className = cur >= 0 ? 'summary-balance-pos' : 'summary-balance-neg';
    }

}

function summaryStatsFor(year, monthIdx, matchUser) {
    const key = year * 100 + monthIdx;
    let inSum = 0, outSum = 0;
    transactions.forEach(t => {
        if (!matchUser(t)) return;
        if (effKey(t) !== key) return;
        const v = parseFloat(t.amount || 0);
        if (t.type === 'income') inSum += v; else outSum += v;
    });
    return { inSum, outSum, net: inSum - outSum };
}

function renderMonthsTimeline(year, monthIdx, matchAll) {
    const box = document.getElementById('months-list');
    if (!box) return;
    box.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'month-year';
    head.textContent = year;
    box.appendChild(head);
    monthNames.forEach((name, i) => {
        const s = summaryStatsFor(year, i, matchAll);
        const btn = document.createElement('button');
        btn.className = 'month-item' + (i === monthIdx ? ' active' : '');
        btn.innerHTML = `<strong>${name.slice(0, 3)} · ${s.net >= 0 ? '+' : '-'} ${formatCurrency(Math.abs(s.net))}</strong>
            <small class="${s.net >= 0 ? 'net-pos' : 'net-neg'}">↑ ${formatCurrency(s.inSum)} · ↓ ${formatCurrency(s.outSum)}</small>`;
        btn.onclick = () => {
            document.getElementById('summary-month-select').value = String(i);
            renderSummary();
        };
        box.appendChild(btn);
    });
}

function compactValue(v) {
    const n = Number(v) || 0;
    if (Math.abs(n) >= 1000) return `${(n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}k`;
    return Math.round(n).toLocaleString('pt-BR');
}

function renderSummaryBars(year, monthIdx, matchUser) {
    const box = document.getElementById('summary-bars');
    if (!box) return;
    const data = monthNames.map((_, i) => summaryStatsFor(year, i, matchUser));
    const max = Math.max(1, ...data.flatMap(d => [d.inSum, d.outSum]));
    box.innerHTML = data.map((d, i) => `
        <div class="bar-group ${i === monthIdx ? 'active' : ''}" title="${monthNames[i]} · entradas ${formatCurrency(d.inSum)} · saídas ${formatCurrency(d.outSum)}">
            <div class="bars">
                <div class="bar-in" style="height:${(d.inSum / max) * 100}%"></div>
                <div class="bar-out" style="height:${(d.outSum / max) * 100}%"></div>
            </div>
            <span>${i + 1}</span>
            <span class="bar-val ${d.net >= 0 ? 'net-pos' : 'net-neg'}">${d.net >= 0 ? '+' : '-'}${compactValue(Math.abs(d.net))}</span>
        </div>`).join('');
}

function renderSummaryLines(year, monthIdx, matchUser) {
    const box = document.getElementById('summary-lines');
    if (!box) return;
    const data = monthNames.map((_, i) => summaryStatsFor(year, i, matchUser));
    const max = Math.max(1, ...data.flatMap(d => [d.inSum, d.outSum]));
    const left = 12, right = 588, top = 12, bottom = 132;
    const x = i => left + i * (right - left) / 11;
    const y = v => bottom - (v / max) * (bottom - top);
    const line = key => data.map((d, i) => `${x(i).toFixed(1)},${y(d[key]).toFixed(1)}`).join(' ');
    const area = key => `M ${x(0).toFixed(1)} ${bottom} ` + data.map((d, i) => `L ${x(i).toFixed(1)} ${y(d[key]).toFixed(1)}`).join(' ') + ` L ${x(11).toFixed(1)} ${bottom} Z`;
    const grid = [0.25, 0.5, 0.75, 1].map(f => {
        const gy = y(max * f).toFixed(1);
        return `<line x1="${left}" y1="${gy}" x2="${right}" y2="${gy}" stroke="var(--border-color)" stroke-width="1" />`;
    }).join('');
    const activeX = x(monthIdx).toFixed(1);
    const activeIn = data[monthIdx].inSum;
    const activeOut = data[monthIdx].outSum;
    box.innerHTML = `
        <div class="lines-legend">
            <span><i class="dot-in"></i> Receitas</span>
            <span><i class="dot-out"></i> Despesas</span>
        </div>
        <div class="lines-active">
            <span>${monthNames[monthIdx]}</span>
            <strong class="in">${formatCurrency(activeIn)}</strong>
            <strong class="out">${formatCurrency(activeOut)}</strong>
        </div>
        <div class="lines-svg">
            <svg viewBox="0 0 600 145" preserveAspectRatio="none">
                <defs>
                    <linearGradient id="gradIn" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" style="stop-color:var(--income-color);stop-opacity:0.35" />
                        <stop offset="100%" style="stop-color:var(--income-color);stop-opacity:0" />
                    </linearGradient>
                    <linearGradient id="gradOut" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" style="stop-color:var(--expense-color);stop-opacity:0.3" />
                        <stop offset="100%" style="stop-color:var(--expense-color);stop-opacity:0" />
                    </linearGradient>
                </defs>
                ${grid}
                <rect x="${Math.max(0, x(monthIdx) - 14).toFixed(1)}" y="${top}" width="28" height="${bottom - top}" fill="var(--primary-glow)" />
                <path d="${area('inSum')}" fill="url(#gradIn)" />
                <path d="${area('outSum')}" fill="url(#gradOut)" />
                <polyline points="${line('inSum')}" fill="none" stroke="var(--income-color)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
                <polyline points="${line('outSum')}" fill="none" stroke="var(--expense-color)" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round" />
                <circle cx="${activeX}" cy="${y(activeIn).toFixed(1)}" r="4" fill="var(--income-color)" stroke="var(--bg-secondary)" stroke-width="2" vector-effect="non-scaling-stroke" />
                <circle cx="${activeX}" cy="${y(activeOut).toFixed(1)}" r="4" fill="var(--expense-color)" stroke="var(--bg-secondary)" stroke-width="2" vector-effect="non-scaling-stroke" />
            </svg>
        </div>
        <div class="lines-months">${monthNames.map((m, i) => `<span class="${i === monthIdx ? 'active' : ''}">${i + 1}</span>`).join('')}</div>`;
}

function renderSummaryCategories(year, monthIdx, matchUser) {
    const box = document.getElementById('summary-categories');
    if (!box) return;
    const byCat = {};
    transactions.forEach(t => {
        if (t.type !== 'expense' || !matchUser(t)) return;
        if (effKey(t) !== year * 100 + monthIdx) return;
        const cat = t.category || 'Sem categoria';
        byCat[cat] = (byCat[cat] || 0) + parseFloat(t.amount || 0);
    });
    const rows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    const total = rows.reduce((s, entry) => s + entry[1], 0);
    box.innerHTML = rows.length ? `
        ${rows.map(([cat, v]) => `
        <div class="category-row">
            <span title="${cat}">${cat}</span>
            <div class="category-bar"><i style="width:${total ? (v / total) * 100 : 0}%"></i></div>
            <span class="category-percent">${(total ? (v / total) * 100 : 0).toFixed(1).replace('.', ',')}%</span>
            <strong>${formatCurrency(v)}</strong>
        </div>`).join('')}
        <div class="category-row category-total">
            <span>Total</span>
            <div class="category-bar"><i style="width:100%"></i></div>
            <span class="category-percent">100,0%</span>
            <strong>${formatCurrency(total)}</strong>
        </div>` : '<p style="opacity:.6;font-size:.8rem">Sem despesas neste mês.</p>';
}

function syncSummarySelects() {
    const pairs = [
        ['year', 'summary-year-select', 'summary-year-current', 'summary-year-options'],
        ['month', 'summary-month-select', 'summary-month-current', 'summary-month-options']
    ];
    pairs.forEach(([kind, selectId, currentId, optionsId]) => {
        const sel = document.getElementById(selectId);
        const current = document.getElementById(currentId);
        const panel = document.getElementById(optionsId);
        if (!sel || !current || !panel) return;
        const active = sel.options[sel.selectedIndex];
        current.textContent = active ? active.textContent : '';
        panel.innerHTML = [...sel.options].map(o => `
            <button type="button" class="summary-option ${o.value === sel.value ? 'active' : ''}" data-value="${o.value}" onclick="chooseSummaryOption('${kind}', this.dataset.value)">${o.textContent}</button>`).join('');
    });
}

function toggleSummaryOptions(kind) {
    const panel = document.getElementById(`summary-${kind}-options`);
    if (!panel) return;
    const open = panel.style.display !== 'block';
    closeSummaryOptions();
    panel.style.display = open ? 'block' : 'none';
}

function closeSummaryOptions() {
    document.querySelectorAll('.summary-select-options').forEach(p => { p.style.display = 'none'; });
}

function chooseSummaryOption(kind, value) {
    const sel = document.getElementById(`summary-${kind}-select`);
    if (!sel) return;
    sel.value = value;
    closeSummaryOptions();
    renderSummary();
}

document.addEventListener('click', (e) => {
    if (!e.target.closest('.summary-select')) closeSummaryOptions();
});

function renderSummary() {
    const titular = configs.titular;
    const t1 = document.getElementById('summary-part1-title');
    if (t1) t1.textContent = titular ? `Resumo — ${titular}` : 'Meu Resumo';
    syncSummarySelects();

    const matchUser = (t) => (!titular || t.user === titular);
    renderSummaryPart('', matchUser);

    const year = parseInt(document.getElementById('summary-year-select').value);
    const monthIdx = parseInt(document.getElementById('summary-month-select').value);
    if (!year || Number.isNaN(monthIdx)) return;
    renderMonthsTimeline(year, monthIdx, matchUser);
    renderSummaryBars(year, monthIdx, matchUser);
    renderSummaryLines(year, monthIdx, matchUser);
    renderSummaryCategories(year, monthIdx, matchUser);
}

async function init() {
    loadFiltersState();
    await loadData();
    populateSelects();
    
    const now = new Date();
    const currentYear = now.getFullYear().toString();
    const currentMonthName = monthNames[now.getMonth()];
    const currentMonthIdx = now.getMonth();

    // DEFINIR FILTROS PADRÃO (Sempre que atualizar a tela)
    activeFilters.year = [currentYear];
    activeFilters.month = [currentMonthName];
    activeFilters.user = configs.titular ? [configs.titular] : [];
    // Na Receitas o Usuário começa livre: mostra pixs e dinheiro de todos
    activeFilters.userIncome = [];
    
    // Status padrão: Pendente (mesmo esquema do Titular). Tipo começa vazio (Igual a Conta e Categoria)
    activeFilters.status = ['Pendente'];
    activeFilters.type = [];
    activeMultiSelect.status = false;
    activeMultiSelect.type = false;
    
    // Garantir que os demais filtros comecem limpos (Exibir Tudo)
    activeFilters.payment = [];
    activeFilters.paymentIncome = [];
    activeFilters.category = [];
    activeFilters.day = [];
    activeMultiSelect.payment = false;
    activeMultiSelect.paymentIncome = false;

    // Salvar este estado inicial para que o localStorage reflita os padrões
    saveFiltersState();
    
    // Popular seletores do resumo
    const summaryYearSelect = document.getElementById('summary-year-select');
    const summaryMonthSelect = document.getElementById('summary-month-select');
    
    // Garantir que o ano atual exista na lista de anos, mesmo que não haja transações nele
    let years = [...new Set(transactions.map(t => getReferenceMonth(t.date, t.payment).year.toString()))];
    if (!years.includes(currentYear)) years.push(currentYear);
    years.sort((a,b) => b-a);
    
    summaryYearSelect.innerHTML = years.map(y => `<option value="${y}">${y}</option>`).join('');
    summaryMonthSelect.innerHTML = monthNames.map((m, i) => `<option value="${i}">${m}</option>`).join('');

    // Setar Ano e Mês atuais nos seletores do resumo
    summaryYearSelect.value = currentYear;
    summaryMonthSelect.value = currentMonthIdx;

    updateUI();
    setupDescAutocomplete();
    // Estado inicial: aba Resumo primeiro
    switchTab('summary');
}

init();
