const mineflayer = require('mineflayer');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 10000;

let bot = null;
let hasLoggedReconnect = false;

let antiAfkInterval = null;
let minecartInterval = null;
let autoEatInterval = null;
let lootChestInterval = null;

let isEating = false;
let isLooting = false;

// ---- HTTP 保活 ----
app.get('/', (req, res) => {
  res.send('地獄豬人塔掛機＋自動收金粒（支援界伏盒）機器人運作中！');
});

app.listen(PORT, () => {
console.log(`[系統] HTTP 服務啟動 端口 ${PORT}`);
});

function clearAllLoops() {
  if (antiAfkInterval) { clearInterval(antiAfkInterval); antiAfkInterval = null; }
  if (minecartInterval) { clearInterval(minecartInterval); minecartInterval = null; }
  if (autoEatInterval) { clearInterval(autoEatInterval); autoEatInterval = null; }
  if (lootChestInterval) { clearInterval(lootChestInterval); lootChestInterval = null; }
}

function createBot() {
  bot = mineflayer.createBot({
    host: '87666test.aternos.me', // 伺服器 IP
    port: 41476,                 // 伺服器 Port
    username: 'small_JJ',       // 記得改成你的假人帳號 ID
    version: '1.16.5'
  });

  // ---- 上線事件 ----
  bot.on('spawn', () => {
    console.log('［系統］機器人加入了遊戲');
    isEating = false;
    isLooting = false;
    startMinecartLoop();
    startAntiAfkLoop();
    startAutoEatLoop();
    startLootChestLoop();
  });

  // ---- 錯誤處理 ----
  bot.on('error', (err) => {
    console.log('［錯誤］類型:', err.name);
    console.log('［錯誤］原因:', err.message);
  });

  // ---- 斷線重連 ----
  bot.on('end', () => {
    console.log('［系統］機器人離開了遊戲');
    hasLoggedReconnect = false;
    isEating = false;
    isLooting = false;
    clearAllLoops();

    setTimeout(() => {
      if (!hasLoggedReconnect) {
        console.log('［系統］斷線重連中...');
        hasLoggedReconnect = true;
      }
      createBot();
    }, 10000);
  });

  // ---- 自動坐礦車 ----
  function startMinecartLoop() {
    if (minecartInterval) clearInterval(minecartInterval);
    minecartInterval = setInterval(async () => {
      if (!bot || !bot.entity || bot.vehicle) return;
      const nearest = Object.values(bot.entities).find(e =>
        (e.name === 'minecart' || e.name === 'minecraft:minecart') &&
        (!e.passengers || e.passengers.length === 0) &&
        bot.entity.position.distanceTo(e.position) <= 3
      );
      if (!nearest) return;
      try {
        await bot.mount(nearest);
        console.log('［系統］已自動坐上掛機礦車');
      } catch {}
    }, 1000);
  }

  // ---- 防 Aternos 踢出（定時微幅轉頭 + 揮手） ----
  function startAntiAfkLoop() {
    if (antiAfkInterval) clearInterval(antiAfkInterval);
    antiAfkInterval = setInterval(() => {
      if (!bot || !bot.entity || isEating || isLooting) return;

      const randomYaw = (Math.random() - 0.5) * Math.PI;
      const randomPitch = (Math.random() - 0.5) * 0.5;
      bot.look(randomYaw, randomPitch, false).catch(() => {});

      bot.swingArm('right');
    }, 15000);
  }

  // ---- 副手自動吃食物 ----
  function startAutoEatLoop() {
    if (autoEatInterval) clearInterval(autoEatInterval);
    autoEatInterval = setInterval(async () => {
      if (!bot || !bot.entity || isLooting) return;

      if (bot.food <= 14 && !isEating) {
        isEating = true;
        try {
          let attempts = 0;
          while (bot && bot.food < 20 && attempts < 10) {
            bot.activateItem(true);
            await sleep(1700);
            bot.deactivateItem();
            attempts++;
          }
        } catch (err) {
          console.log('［錯誤］進食異常:', err.message);
        } finally {
          isEating = false;
        }
      }
    }, 2000);
  }

  // ---- 將身上金粒存入附近的界伏盒 ----
  async function depositGoldToShulker() {
    if (!bot) return false;

    // 找出 4 格內所有的界伏盒（支援原色與所有染色界伏盒）
    const shulkerPositions = bot.findBlocks({
      matching: (block) => block.name && block.name.includes('shulker_box'),
      maxDistance: 4,
      count: 5
    });

    if (!shulkerPositions.length) {
      console.log('［警告］背包滿了，但附近 4 格內找不到界伏盒！');
      return false;
    }

    for (const pos of shulkerPositions) {
      const shulkerBlock = bot.blockAt(pos);
      if (!shulkerBlock) continue;

      try {
        console.log('［存貨］背包已滿，正在打開界伏盒存入金粒...');
        const window = await bot.openContainer(shulkerBlock);
        await sleep(300);

        // 找出假人主背包內所有的金粒（不會動到副手食物）
        const goldItems = bot.inventory.items().filter(item => item.name === 'gold_nugget');

        for (const item of goldItems) {
          try {
            await window.deposit(item.type, null, item.count);
            console.log(［存貨］已將 ${item.count} 個金粒存入界伏盒);
            await sleep(250);
          } catch (e) {
            // 如果這個界伏盒已經塞滿，跳出內層迴圈換下一個界伏盒試試
            console.log('［提示］此界伏盒空間已滿:', e.message);
            break;
          }
        }

        window.close();
        await sleep(400);

        // 如果存完後背包清出空間了，就回傳 true
        if (bot.inventory.emptySlotCount() > 0) {
          return true;
        }
      } catch (err) {
        console.log('［錯誤］打開界伏盒失敗（請確認界伏盒上方沒有方塊擋住）:', err.message);
      }
    }

    return bot.inventory.emptySlotCount() > 0;
  }

  // ---- 自動開箱拿金粒（每格精準留 1 個，滿包自動轉存界伏盒） ----
  function startLootChestLoop() {
    if (lootChestInterval) clearInterval(lootChestInterval);

    lootChestInterval = setInterval(async () => {
      if (!bot || !bot.entity || isEating || isLooting) return;

      isLooting = true;
      try {
        // 1. 檢查背包是否已滿，若滿了先存進界伏盒
        if (bot.inventory.emptySlotCount() === 0) {
          const freedSpace = await depositGoldToShulker();
          if (!freedSpace) {
            console.log('［系統］假人背包與界伏盒皆已滿，暫停拿取金粒');
            return;
          }
        }

        // 2. 找出距離 4 格內所有的箱子方塊
        const chestBlocks = bot.findBlocks({
          matching: (block) => block.name === 'chest' || block.name === 'trapped_chest',
          maxDistance: 4,
          count: 10
        });

        const visitedKeys = new Set();
        const uniqueChests = [];

        for (const pos of chestBlocks) {
          const block = bot.blockAt(pos);
          if (!block) continue;
          const props = block.getProperties();
          if (props && props.type === 'right') continue;

          const key = ${pos.x},${pos.y},${pos.z};
          if (!visitedKeys.has(key)) {
            visitedKeys.add(key);
            uniqueChests.push(block);
          }
        }

        // 3. 依序打開 3 個大箱子拿金粒
        for (const chestBlock of uniqueChests) {
          if (!bot) break;

          // 如果中途背包滿了，先關箱子 -> 存界伏盒 -> 再繼續
          if (bot.inventory.emptySlotCount() === 0) {
            const freedSpace = await depositGoldToShulker();
            if (!freedSpace) break;
          }

          const window = await bot.openContainer(chestBlock);
          await sleep(300);

          for (let i = 0; i < window.inventoryStart; i++) {
            const item = window.slots[i];
            if (item && item.name === 'gold_nugget' && item.count > 1) {
              if (bot.inventory.emptySlotCount() === 0) break;

              const takeCount = item.count - 1;
              try {
                await window.withdraw(item.type, null, takeCount);
                console.log(［收成］從箱子第 ${i + 1} 格拿走 ${takeCount} 個金粒（保留 1 個）);
                await sleep(250);
              } catch (e) {
                console.log('［警告］拿取失敗:', e.message);
                break;
              }
            }
          }

          window.close();
          await sleep(400);
        }
      } catch (err) {
        console.log('［錯誤］收成流程異常:', err.message);
      } finally {
        isLooting = false;
      }
    }, 60000);
  }

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

// ---- 啟動 ----
createBot();
