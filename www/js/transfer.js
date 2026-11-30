/* ============================================================
 * ScanTools 互传模块 - 局域网点对点直传版
 * ============================================================ */
const TransferModule = (() => {
  let discoveredDevices = new Set();
  let isReceiverMode = false;

  function init() {
    // 切换 Tab 时自动开始搜索
    document.querySelector('[data-tab="transfer"]')?.addEventListener('click', () => {
      searchDevices();
    });

    // 原生收到文件后的回调
    window.onFileReceived = function() {
      alert('🎉 收到一个文件！已保存到你设置的文件夹中。');
    };
  }

  function searchDevices() {
    const listEl = document.getElementById('device-list');
    if (!listEl) return;
    
    listEl.innerHTML = '<div class="hint-text" style="padding: 20px 0;">正在扫描同一 WiFi 下的设备...</div>';
    discoveredDevices.clear();

    if (window.NativeSAF && window.NativeSAF.startDiscovery) {
      window.NativeSAF.startDiscovery();
    } else {
      // 浏览器测试模拟
      setTimeout(() => {
        onDeviceFound("192.168.1.10", "📱 小米14 (模拟)");
        onDeviceFound("192.168.1.20", "📱 三星S24 (模拟)");
      }, 1000);
    }
  }

  // 原生发现设备回调
  window.onDeviceFound = function(ip, deviceName) {
    if (discoveredDevices.has(ip)) return;
    discoveredDevices.add(ip);

    const listEl = document.getElementById('device-list');
    if (!listEl) return;
    if (listEl.querySelector('.hint-text')) listEl.innerHTML = '';

    const div = document.createElement('div');
    div.className = 'history-item';
    div.innerHTML = `
      <div class="history-item-info">
        <div class="history-item-name">${deviceName}</div>
        <div class="history-item-sub">IP: ${ip} · 点击发送</div>
      </div>
      <button class="btn btn-sm btn-green" style="width: 70px; margin-top: 0;" onclick="TransferModule.sendFileTo('${ip}')">发送</button>
    `;
    listEl.appendChild(div);
  };

  // 开启本机作为接收端
  function toggleReceiver() {
    if (!window.NativeSAF || !window.NativeSAF.startHttpReceiver) {
      alert('请在 App 内测试');
      return;
    }
    
    isReceiverMode = !isReceiverMode;
    const btn = document.querySelector('[data-action="toggle-receiver"]');
    
    if (isReceiverMode) {
      window.NativeSAF.startHttpReceiver();
      alert('✅ 已开启接收模式，请让另一台手机发送文件给你');
      if (btn) {
        btn.textContent = "🛑 关闭接收模式";
        btn.classList.replace('btn-blue', 'btn-gray');
      }
    } else {
      alert('已关闭接收模式（需重启 App 彻底关闭端口）');
      if (btn) {
        btn.textContent = "📡 开启接收模式";
        btn.classList.replace('btn-gray', 'btn-blue');
      }
    }
  }

  // 发送文件
  function sendFileTo(ip) {
    const input = document.createElement('input');
    input.type = 'file';
    input.onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      
      showProgress(file.name, file.size);
      
      try {
        const response = await fetch(`http://${ip}:8889/upload`, {
          method: 'POST',
          body: file,
          headers: { 'Content-Type': 'application/octet-stream' }
        });
        
        if (response.ok) {
          alert('✅ 文件发送成功！');
        } else {
          alert('❌ 发送失败，对方可能未开启接收模式');
        }
      } catch (err) {
        alert('传输错误: ' + err.message);
      } finally {
        document.getElementById('transfer-progress-bar').style.display = 'none';
      }
    };
    input.click();
  }

  function showProgress(filename, totalBytes) {
    const progressBar = document.getElementById('transfer-progress-bar');
    if (!progressBar) return;
    
    progressBar.style.display = 'block';
    document.getElementById('transfer-filename').textContent = filename;
    document.getElementById('transfer-progress-fill').style.width = '100%';
    document.getElementById('transfer-progress-fill').style.backgroundColor = '#4caf50';
    document.getElementById('transfer-stats').textContent = '正在发送...';
  }

  return {
    init,
    searchDevices,
    sendFileTo,
    toggleReceiver
  };
})();

window.TransferModule = TransferModule;