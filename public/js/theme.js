// Nút sáng / tối, nhớ lựa chọn trong localStorage. Nạp trong <head> để không bị chớp màu.
(function () {
    var root = document.documentElement, saved = null;
    try { saved = localStorage.getItem('theme'); } catch (e) {}
    var dark = saved ? saved === 'dark' : !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    function apply() {
        root.classList.toggle('dark', dark);
        var b = document.getElementById('themeBtn');
        if (b) b.textContent = dark ? '☀️ Sáng' : '🌙 Tối';
    }
    apply();
    document.addEventListener('DOMContentLoaded', function () {
        var b = document.getElementById('themeBtn');
        if (!b) return;
        apply();
        b.addEventListener('click', function () {
            dark = !dark;
            try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch (e) {}
            apply();
        });
    });
})();
