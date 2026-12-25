import ExpoModulesCore
import UIKit

public class RoomScanModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RoomScan")

    Function("isSupported") { () -> Bool in
      #if targetEnvironment(simulator)
      return false
      #else
      return RoomScanViewController.isSupported
      #endif
    }

    /// Resolves with JSON describing the room, or null when the user cancels.
    AsyncFunction("scan") { (promise: Promise) in
      #if targetEnvironment(simulator)
      promise.reject("ERR_ROOM_SCAN", "Room scanning needs an iPhone Pro or iPad Pro.")
      #else
      guard RoomScanViewController.isSupported, let host = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_ROOM_SCAN", "Room scanning needs an iPhone Pro or iPad Pro.")
        return
      }
      let scanner = RoomScanViewController { result in
        switch result {
        case .success(let json): promise.resolve(json)
        case .failure(let error): promise.reject("ERR_ROOM_SCAN", error.localizedDescription)
        }
      }
      scanner.modalPresentationStyle = .fullScreen
      host.present(scanner, animated: true)
      #endif
    }.runOnQueue(.main)
  }
}
