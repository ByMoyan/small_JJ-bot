
const mineflayer = require('mineflayer');
const express = require('express');

const app = express();
const PORT = process.env.PORT || 10000;

let bot = null;

let antiAfkInterval = null;
let minecartInterval = null;
let autoEatInterval = null;
let lootChestInterval = null;
let reconnectTimeout = null;

let isEating = false;
let isLooting = false;
let isReconnecting = false;

// ---- HTTP 保活 ----
app.get('/', (req, res) => {
  res.send('地獄豬人塔掛機＋自動收金粒（支援界伏盒）機器人運作中！');
});

app.listen(PORT, () => {
  console.log(`[系統] HTTP 服務啟動 端口 ${PORT}`);
});

// ---- 延遲函數 ----
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// ---- 清除所有計時器 ----
function clearAllLoops() {
  if (antiAfkInterval) {
    clearInterval(antiAfkInterval);
    antiAfkInterval = null;
  }

  if (minecartInterval) {
    clearInterval(minecartInterval);
    minecartInterval = null;
  }

  if (autoEatInterval) {
    clearInterval(autoEatInterval);
    autoEatInterval = null;
  }

  if (lootChestInterval) {
    clearInterval(lootChestInterval);
    lootChestInterval = null;
  }
}

// ---- 建立機器人 ----
function createBot() {
  if (bot) {
    try {
      bot.removeAllListeners();
    } catch {}
  }

  console.log('[系統] 正在連接 Minecraft 伺服器...');

  const currentBot = mineflayer.createBot({
    host: '87666test.aternos.me',
    port: 41476,
    username: 'small_JJ',
    version: '1.16.5'
  });

  bot = currentBot;

  // ---- 上線事件 ----
  currentBot.on('spawn', () => {
    if (bot !== currentBot) return;

    console.log('[系統] 機器人加入了遊戲');

    isEating = false;
    isLooting = false;
    isReconnecting = false;

    if (reconnectTimeout) {
      clearTimeout(reconnectTimeout);
      reconnectTimeout = null;
    }

    clearAllLoops();

    startMinecartLoop(currentBot);
    startAntiAfkLoop(currentBot);
    startAutoEatLoop(currentBot);
    startLootChestLoop(currentBot);
  });

  // ---- 錯誤處理 ----
  currentBot.on('error', (err) => {
    console.log('[錯誤] 類型:', err.name);
    console.log('[錯誤] 原因:', err.message);
  });

  // ---- 斷線重連 ----
  currentBot.on('end', () => {
    if (bot !== currentBot) return;

    console.log('[系統] 機器人離開了遊戲');

    bot = null;
    isEating = false;
    isLooting = false;

    clearAllLoops();

    if (reconnectTimeout) return;

    reconnectTimeout = setTimeout(() => {
      reconnectTimeout = null;

      if (!isReconnecting) {
        console.log('[系統] 斷線重連中...');
        isReconnecting = true;
      }

      createBot();
    }, 10000);
  });

  // ---- 自動坐礦車 ----
  function startMinecartLoop(targetBot) {
    minecartInterval = setInterval(async () => {
      if (
        bot !== targetBot ||
        !targetBot.entity ||
        targetBot.vehicle
      ) return;

      const nearest = Object.values(targetBot.entities).find(e =>
        (e.name === 'minecart' || e.name === 'minecraft:minecart') &&
        (!e.passengers || e.passengers.length === 0) &&
        targetBot.entity.position.distanceTo(e.position) <= 3
      );

      if (!nearest) return;

      try {
        await targetBot.mount(nearest);
        console.log('[系統] 已自動坐上掛機礦車');
      } catch (err) {
        console.log('[提示] 坐礦車失敗:', err.message);
      }
    }, 1000);
  }

  // ---- 防 AFK ----
  function startAntiAfkLoop(targetBot) {
    antiAfkInterval = setInterval(() => {
      if (
        bot !== targetBot ||
        !targetBot.entity ||
        isEating ||
        isLooting
      ) return;

      const randomYaw = (Math.random() - 0.5) * Math.PI;
      const randomPitch = (Math.random() - 0.5) * 0.5;

      targetBot.look(randomYaw, randomPitch, false).catch(() => {});

      try {
        targetBot.swingArm('right');
      } catch {}
    }, 15000);
  }

  // ---- 副手自動吃食物 ----
  function startAutoEatLoop(targetBot) {
    autoEatInterval = setInterval(async () => {
      if (
        bot !== targetBot ||
        !targetBot.entity ||
        isLooting ||
        isEating
      ) return;

      if (targetBot.food <= 14) {
        isEating = true;

        try {
          let attempts = 0;

          while (
            bot === targetBot &&
            targetBot.entity &&
            targetBot.food < 20 &&
            attempts < 10
          ) {
            targetBot.activateItem(true);

            await sleep(1700);

            targetBot.deactivateItem();

            attempts++;
          }
        } catch (err) {
          console.log('[錯誤] 進食異常:', err.message);
        } finally {
          isEating = false;
        }
      }
    }, 2000);
  }

  // ---- 將身上金粒存入附近界伏盒 ----
  async function depositGoldToShulker(targetBot) {
    if (
      bot !== targetBot ||
      !targetBot.entity
    ) return false;

    const shulkerPositions = targetBot.findBlocks({
      matching: block =>
        block.name && block.name.includes('shulker_box'),
      maxDistance: 4,
      count: 5
    });

    if (!shulkerPositions.length) {
      console.log('[警告] 背包滿了，但附近 4 格內找不到界伏盒！');
      return false;
    }

    for (const pos of shulkerPositions) {
      if (bot !== targetBot) return false;

      const shulkerBlock = targetBot.blockAt(pos);
      if (!shulkerBlock) continue;

      let window = null;

      try {
        console.log('[存貨] 正在打開界伏盒存入金粒...');

        window = await targetBot.openContainer(shulkerBlock);

        await sleep(300);

        const goldItems = targetBot.inventory.items().filter(
          item => item.name === 'gold_nugget'
        );

        for (const item of goldItems) {
          if (bot !== targetBot) break;

          try {
            await window.deposit(
              item.type,
              null,
              item.count
            );

            console.log(
              `[存貨] 已將 ${item.count} 個金粒存入界伏盒`
            );

            await sleep(250);
          } catch (err) {
            console.log('[提示] 此界伏盒可能已滿:', err.message);
            break;
          }
        }

      } catch (err) {
        console.log(
          '[錯誤] 打開界伏盒失敗:',
          err.message
        );
      } finally {
        if (window) {
          try {
            window.close();
          } catch {}
        }
      }

      await sleep(400);

      if (targetBot.inventory.emptySlotCount() > 0) {
        console.log('[存貨] 已成功清出背包空間');
        return true;
      }
    }

    return targetBot.inventory.emptySlotCount() > 0;
  }

  // ---- 自動開箱拿金粒 ----
  function startLootChestLoop(targetBot) {
    lootChestInterval = setInterval(async () => {
      if (
        bot !== targetBot ||
        !targetBot.entity ||
        isEating ||
        isLooting
      ) return;

      isLooting = true;

      try {
        // 1. 背包滿時先存入界伏盒
        if (targetBot.inventory.emptySlotCount() === 0) {
          const freedSpace = await depositGoldToShulker(targetBot);

          if (!freedSpace) {
            console.log('[系統] 背包與界伏盒皆已滿，暫停拿取金粒');
            return;
          }
        }

        if (bot !== targetBot) return;

        // 2. 搜尋附近箱子
        const chestBlocks = targetBot.findBlocks({
          matching: block =>
            block.name === 'chest' ||
            block.name === 'trapped_chest',
          maxDistance: 4,
          count: 10
        });

        const visitedKeys = new Set();
        const uniqueChests = [];

        for (const pos of chestBlocks) {
          const block = targetBot.blockAt(pos);
          if (!block) continue;

          const props = block.getProperties();

          // 排除雙箱子的右半邊
          if (props && props.type === 'right') continue;

          const key = `${pos.x},${pos.y},${pos.z}`;

          if (!visitedKeys.has(key)) {
            visitedKeys.add(key);
            uniqueChests.push(block);
          }
        }

        // 3. 依序開箱
        for (const chestBlock of uniqueChests) {
          if (bot !== targetBot) break;

          if (!targetBot.entity) break;

          // 背包滿時先存貨
          if (targetBot.inventory.emptySlotCount() === 0) {
            const freedSpace = await depositGoldToShulker(targetBot);

            if (!freedSpace) break;
          }

          let window = null;

          try {
            window = await targetBot.openContainer(chestBlock);

            await sleep(300);

            // 只搜尋箱子本身的格子
            for (let i = 0; i < window.inventoryStart; i++) {
              if (bot !== targetBot) break;

              const item = window.slots[i];

              if (
                item &&
                item.name === 'gold_nugget' &&
                item.count > 1
              ) {
                if (targetBot.inventory.emptySlotCount() === 0) {
                  break;
                }

                const takeCount = item.count - 1;

                try {
                  await window.withdraw(
                    item.type,
                    null,
                    takeCount
                  );

                  console.log(
                    `[收成] 從箱子第 ${i + 1} 格拿走 ${takeCount} 個金粒（保留 1 個）`
                  );

                  await sleep(250);

                } catch (err) {
                  console.log('[警告] 拿取失敗:', err.message);
                  break;
                }
              }
            }

          } catch (err) {
            console.log('[錯誤] 開箱失敗:', err.message);
          } finally {
            if (window) {
              try {
                window.close();
              } catch {}
            }
          }

          await sleep(400);
        }

      } catch (err) {
        console.log('[錯誤] 收成流程異常:', err.message);

      } finally {
        isLooting = false;
      }

    }, 60000);
  }
}

// ---- 啟動 ----
createBot();
