# Tạo bài mẫu .pka (pip install pktlib — MIT). Chạy từ gốc dự án: python scripts/make-cisco-examples.py
from pktlib import Network
from pktlib.activity import make_activity, diff_items
OUT = 'public/examples/cisco/'
M = '255.255.255.0'
F, G = 'FastEthernet0', 'GigabitEthernet0/0'

def lan(done):
    n = Network.new(seed=1); s = n.switch('SW1', at=(400, 120))
    for i in (1, 2, 3):
        p = n.pc(f'PC{i}', at=(150 + i * 130, 300), **({'ip': f'192.168.1.{i}/24'} if done else {}))
        n.connect(p, F, s, f'FastEthernet0/{i}')
    if done: s.config('hostname SW1')
    n.note('LAN 192.168.1.0/24', (330, 40))
    return n

def vlan(done):
    n = Network.new(seed=2); r = n.router('R1', '2911', at=(400, 80)); s = n.switch('SW1', at=(400, 220))
    n.connect(r, G, s, 'GigabitEthernet0/1')
    for i, v, x in ((1, 10, 250), (2, 20, 550)):
        p = n.pc(f'PC{i}', at=(x, 360), ip=f'192.168.{v}.2/24', gateway=f'192.168.{v}.1')
        n.connect(p, F, s, f'FastEthernet0/{i}')
    if done:
        s.config('vlan 10\nvlan 20\ninterface FastEthernet0/1\n switchport mode access\n switchport access vlan 10\ninterface FastEthernet0/2\n switchport mode access\n switchport access vlan 20\ninterface GigabitEthernet0/1\n switchport mode trunk')
        r.config(f'interface {G}\n no shutdown\n' + ''.join(f'interface {G}.{v}\n encapsulation dot1Q {v}\n ip address 192.168.{v}.1 {M}\n' for v in (10, 20)))
    n.note('VLAN 10: 192.168.10.0/24', (180, 420)); n.note('VLAN 20: 192.168.20.0/24', (500, 420))
    return n

def routed(kind, seed):
    def build(done):
        n = Network.new(seed=seed)
        a = n.router('R1', '2911', at=(250, 130)); b = n.router('R2', '2911', at=(550, 130))
        n.connect(a, G, b, G)
        for i, r in ((1, a), (2, b)):
            p = n.pc(f'PC{i}', at=(250 if i == 1 else 550, 300), ip=f'192.168.{i}.10/24', gateway=f'192.168.{i}.1')
            n.connect(p, F, r, 'GigabitEthernet0/1')
            if done:
                c = f'interface {G}\n ip address 10.0.0.{i} 255.255.255.252\n no shutdown\ninterface GigabitEthernet0/1\n ip address 192.168.{i}.1 {M}\n no shutdown\n'
                nets = f' network 10.0.0.0\n network 192.168.{i}.0\n'
                if kind == 'static': c += f'ip route 192.168.{3 - i}.0 {M} 10.0.0.{3 - i}'
                if kind == 'rip': c += 'router rip\n version 2\n' + nets + ' no auto-summary'
                if kind == 'eigrp': c += 'router eigrp 100\n' + nets + ' no auto-summary'
                r.config(c)
        n.note('10.0.0.0/30', (370, 70)); n.note('192.168.1.0/24', (200, 360)); n.note('192.168.2.0/24', (500, 360))
        return n
    return build

def nat(done):
    n = Network.new(seed=6)
    r = n.router('R1', '2911', at=(330, 120)); isp = n.router('ISP', '2911', at=(560, 120))
    s = n.switch('SW1', at=(330, 240)); n.connect(r, G, isp, G); n.connect(r, 'GigabitEthernet0/1', s, 'GigabitEthernet0/1')
    for i, x in ((1, 230), (2, 430)):
        p = n.pc(f'PC{i}', at=(x, 360), ip=f'192.168.1.{i + 9}/24', gateway='192.168.1.1'); n.connect(p, F, s, f'FastEthernet0/{i}')
    isp.config(f'interface {G}\n ip address 203.0.113.2 255.255.255.252\n no shutdown')
    if done:
        r.config(f'access-list 1 permit 192.168.1.0 0.0.0.255\ninterface {G}\n ip address 203.0.113.1 255.255.255.252\n ip nat outside\n no shutdown\ninterface GigabitEthernet0/1\n ip address 192.168.1.1 {M}\n ip nat inside\n no shutdown\nip nat inside source list 1 interface {G} overload\nip route 0.0.0.0 0.0.0.0 203.0.113.2')
    n.note('LAN 192.168.1.0/24', (260, 420)); n.note('Internet 203.0.113.0/30', (400, 60))
    return n

WAN = ['R1: G0/0 = 10.0.0.1/30, G0/1 = 192.168.1.1/24', 'R2: G0/0 = 10.0.0.2/30, G0/1 = 192.168.2.1/24', 'Bật các cổng (no shutdown).']
LABS = [
    ('01-lan-co-ban', lan, ['Đặt tên switch là SW1.', 'PC1, PC2, PC3 lần lượt nhận 192.168.1.1, .2, .3 /24.', 'Kiểm tra bằng ping.']),
    ('02-vlan-trunk', vlan, ['SW1: tạo VLAN 10, 20; Fa0/1 thuộc VLAN 10, Fa0/2 thuộc VLAN 20.', 'G0/1 của SW1 là trunk.', 'R1: G0/0.10 = 192.168.10.1/24, G0/0.20 = 192.168.20.1/24.']),
    ('03-dinh-tuyen-tinh', routed('static', 3), WAN + ['Thêm định tuyến tĩnh tới mạng LAN bên kia.']),
    ('04-rip-v2', routed('rip', 4), WAN + ['Cấu hình RIP version 2, no auto-summary.']),
    ('05-eigrp', routed('eigrp', 5), WAN + ['Cấu hình EIGRP AS 100, no auto-summary.']),
    ('06-nat-pat', nat, ['R1: G0/0 = 203.0.113.1/30 (nat outside), G0/1 = 192.168.1.1/24 (nat inside).', 'PAT: access-list 1 cho 192.168.1.0/24, overload ra G0/0.', 'Đường mặc định qua 203.0.113.2.']),
]
for name, build, steps in LABS:
    answer, start = build(True), build(False)
    act = make_activity(answer, start, diff_items(answer, start), '\n'.join(f'{i}. {t}' for i, t in enumerate(steps, 1)))
    act.save(OUT + name + '.pka')
    ok = [r for _, r in act.score(act.answer)]; no = [r for _, r in act.score(act.initial)]
    print(name, 'mục chấm', len(ok), 'đáp án đạt', sum(ok), 'ban đầu đạt', sum(no))
