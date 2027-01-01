// The toolbar gesture grants activeTab. Re-clicking it on a newly selected
// site should also wake an already open panel in the same window.
chrome.action.onClicked.addListener(tab => {
  chrome.sidePanel.open({ windowId: tab.windowId }).then(() => {
    chrome.runtime.sendMessage({ type: 'tiny-activated', windowId: tab.windowId }).catch(() => {});
  }).catch(() => {});
});
