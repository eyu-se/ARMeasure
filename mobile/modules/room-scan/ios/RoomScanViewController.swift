#if !targetEnvironment(simulator)
import ARKit
import RoomPlan
import UIKit
import simd

/// Apple's scanning view with Cancel, Done and "Use this scan" buttons.
final class RoomScanViewController: UIViewController, RoomCaptureViewDelegate {
  static var isSupported: Bool { RoomCaptureSession.isSupported }

  private let completion: (Result<String?, Error>) -> Void
  private var finished = false
  private var captureView: RoomCaptureView!
  private var room: CapturedRoom?
  private let cancelButton = UIButton(type: .system)
  private let doneButton = UIButton(type: .system)
  private let busy = UIActivityIndicatorView(style: .large)

  init(completion: @escaping (Result<String?, Error>) -> Void) {
    self.completion = completion
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { nil }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    captureView = RoomCaptureView(frame: view.bounds)
    captureView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    captureView.delegate = self
    view.addSubview(captureView)

    style(cancelButton, title: "Cancel", color: .darkGray, action: #selector(cancel))
    style(doneButton, title: "Done", color: UIColor(red: 0.725, green: 0.227, blue: 0.039, alpha: 1), action: #selector(done))
    let buttons = UIStackView(arrangedSubviews: [cancelButton, doneButton])
    buttons.distribution = .fillEqually
    buttons.spacing = 12
    buttons.translatesAutoresizingMaskIntoConstraints = false
    busy.color = .white
    busy.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(buttons)
    view.addSubview(busy)
    NSLayoutConstraint.activate([
      buttons.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor, constant: 16),
      buttons.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor, constant: -16),
      buttons.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -12),
      buttons.heightAnchor.constraint(equalToConstant: 50),
      busy.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      busy.centerYAnchor.constraint(equalTo: view.centerYAnchor),
    ])
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    UIApplication.shared.isIdleTimerDisabled = true
    if room == nil { captureView.captureSession.run(configuration: RoomCaptureSession.Configuration()) }
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    UIApplication.shared.isIdleTimerDisabled = false
  }

  private func style(_ button: UIButton, title: String, color: UIColor, action: Selector) {
    button.setTitle(title, for: .normal)
    button.setTitleColor(.white, for: .normal)
    button.titleLabel?.font = .preferredFont(forTextStyle: .headline)
    button.backgroundColor = color
    button.layer.cornerRadius = 6
    button.addTarget(self, action: action, for: .touchUpInside)
  }

  @objc private func cancel() {
    captureView.captureSession.stop()
    finish(.success(nil))
  }

  /// First tap ends the scan and shows the result. The second accepts it.
  @objc private func done() {
    if let room {
      finish(Result { try Self.json(room) })
    } else {
      doneButton.isEnabled = false
      doneButton.alpha = 0.5
      busy.startAnimating()
      captureView.captureSession.stop()
    }
  }

  private func finish(_ result: Result<String?, Error>) {
    guard !finished else { return }
    finished = true
    dismiss(animated: true) { self.completion(result) }
  }

  // MARK: RoomCaptureViewDelegate

  func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool {
    if let error { finish(.failure(error)) }
    return error == nil && !finished
  }

  func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
    if let error { return finish(.failure(error)) }
    busy.stopAnimating()
    room = processedResult
    doneButton.isEnabled = true
    doneButton.alpha = 1
    doneButton.setTitle("Use this scan", for: .normal)
  }

  // MARK: What the app gets. Read by shared/src/roomplan.ts.

  private static func json(_ room: CapturedRoom) throws -> String {
    let walls = room.walls.map { wall -> [String: Any] in
      var item = surface(wall)
      if let curve = wall.curve {
        let sweep = abs(curve.endAngle.converted(to: .radians).value - curve.startAngle.converted(to: .radians).value)
        item["curve"] = ["radius": Double(curve.radius), "sweep": sweep]
      } else {
        item["curve"] = NSNull()
      }
      var polygon: [[Double]] = []
      if #available(iOS 17.0, *) { polygon = wall.polygonCorners.map { [Double($0.x), Double($0.y), Double($0.z)] } }
      item["polygon"] = polygon
      return item
    }
    func holes(_ list: [CapturedRoom.Surface], _ kind: String) -> [[String: Any]] {
      list.map { hole in
        var item = surface(hole)
        item["kind"] = kind
        item["parent"] = NSNull()
        if #available(iOS 17.0, *), let parent = hole.parentIdentifier { item["parent"] = parent.uuidString }
        return item
      }
    }
    let result: [String: Any] = [
      "walls": walls,
      "holes": holes(room.doors, "door") + holes(room.windows, "window") + holes(room.openings, "opening"),
    ]
    return String(decoding: try JSONSerialization.data(withJSONObject: result), as: UTF8.self)
  }

  private static func surface(_ s: CapturedRoom.Surface) -> [String: Any] {
    let t = s.transform
    let m = [t.columns.0, t.columns.1, t.columns.2, t.columns.3].flatMap { [Double($0.x), Double($0.y), Double($0.z), Double($0.w)] }
    return ["id": s.identifier.uuidString, "m": m, "size": [Double(s.dimensions.x), Double(s.dimensions.y)]]
  }
}
#endif
