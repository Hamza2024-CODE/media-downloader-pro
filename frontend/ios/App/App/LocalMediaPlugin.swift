import Foundation
import Capacitor
import AVFoundation
import MediaPlayer
import UIKit
import Network

@objc(LocalMediaPlugin)
public class LocalMediaPlugin: CAPPlugin, CAPBridgedPlugin, URLSessionDownloadDelegate {
    public let identifier = "LocalMediaPlugin"
    public let jsName = "LocalMedia"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "analyzeUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startDownload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "convertLocalFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pauseDownload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancelDownload", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getFileUri", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "probeLocalFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareLocalFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteLocalFile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateEngine", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hasPhoneMediaPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scanPhoneMedia", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgPlay", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgPause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgResume", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgSeek", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgSetSpeed", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "bgStop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "consumeSharedUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isWifiConnected", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "updateLocalTags", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "saveToPhoneGallery", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "startQrShareServer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stopQrShareServer", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setSystemBarsTheme", returnType: CAPPluginReturnPromise),
    ]

    private let stateLock = NSLock()
    private var activeTasks: [String: URLSessionDownloadTask] = [:]
    private var resumeDataMap: [String: Data] = [:]
    private var taskMetaMap: [Int: DownloadJobContext] = [:]
    private var cancelledJobs: Set<String> = []
    private var pausedJobs: Set<String> = []

    private lazy var downloadSession: URLSession = {
        let config = URLSessionConfiguration.default
        config.waitsForConnectivity = true
        config.timeoutIntervalForRequest = 60
        config.timeoutIntervalForResource = 3600
        return URLSession(configuration: config, delegate: self, delegateQueue: nil)
    }()

    // Background audio/video player
    private var avPlayer: AVPlayer?
    private var playerTimeObserver: Any?
    private var playerEndObserver: NSObjectProtocol?
    private var playbackRate: Float = 1.0
    private var currentTrackTitle: String = "Media Downloader Pro"
    private var currentTrackArtist: String = "Local Library"
    private var remoteCommandsConfigured = false

    private struct DownloadJobContext {
        let jobUuid: String
        let mediaType: String
        let targetFormat: String
        let title: String
        let trimStart: String?
        let trimEnd: String?
        let startedAt: Date
        var lastEmitAt: Date
        var lastBytes: Int64
    }

    // MARK: - Storage Helpers

    private func mediaRootDirectory() throws -> URL {
        let docs = try FileManager.default.url(
            for: .documentDirectory,
            in: .userDomainMask,
            appropriateFor: nil,
            create: true
        )
        let dir = docs.appendingPathComponent("MediaDownloaderPro", isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        return dir
    }

    private func safeFilename(_ name: String) throws -> String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let base = (trimmed as NSString).lastPathComponent
        if base.isEmpty || base == "." || base == ".." || trimmed.contains("/") || trimmed.contains("\\") {
            throw NSError(domain: "LocalMedia", code: 400, userInfo: [NSLocalizedDescriptionKey: "Invalid filename."])
        }
        return base
    }

    private func sanitizeStem(_ raw: String) -> String {
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_ "))
        let filtered = raw.unicodeScalars.map { allowed.contains($0) ? Character($0) : "_" }
        let collapsed = String(filtered)
            .replacingOccurrences(of: "\\s+", with: "_", options: .regularExpression)
            .trimmingCharacters(in: CharacterSet(charactersIn: "._"))
        return collapsed.isEmpty ? "media" : String(collapsed.prefix(64))
    }

    private func mimeTypeForExtension(_ ext: String) -> String {
        switch ext.lowercased() {
        case "mp4", "m4v": return "video/mp4"
        case "mov": return "video/quicktime"
        case "webm": return "video/webm"
        case "mkv": return "video/x-matroska"
        case "mp3": return "audio/mpeg"
        case "m4a", "aac": return "audio/mp4"
        case "wav": return "audio/wav"
        case "flac": return "audio/flac"
        case "opus", "ogg": return "audio/ogg"
        default: return "application/octet-stream"
        }
    }

    private func formatLabel(_ ext: String) -> String {
        switch ext.lowercased() {
        case "mp4", "m4v", "mov": return "MP4 Video"
        case "m4a": return "M4A Audio"
        case "mp3": return "MP3 Audio"
        case "wav": return "WAV Audio"
        case "flac": return "FLAC Audio"
        case "webm": return "WebM Media"
        default: return "\(ext.uppercased()) Media"
        }
    }

    // MARK: - SSRF & URL Validation

    private func isBlockedIPv4(_ host: String) -> Bool {
        let parts = host.split(separator: ".").compactMap { UInt8($0) }
        guard parts.count == 4 else { return false }
        let a = parts[0], b = parts[1]
        if a == 0 || a == 10 || a == 127 { return true }
        if a == 100 && (64...127).contains(b) { return true }
        if a == 169 && b == 254 { return true }
        if a == 172 && (16...31).contains(b) { return true }
        if a == 192 && b == 168 { return true }
        if a == 192 && b == 0 { return true }
        if a == 198 && (18...19).contains(b) { return true }
        if a >= 224 { return true }
        return false
    }

    private func isBlockedIPv6(_ host: String) -> Bool {
        let cleaned = host.trimmingCharacters(in: CharacterSet(charactersIn: "[]")).lowercased()
        if cleaned == "::1" || cleaned == "::" || cleaned == "0:0:0:0:0:0:0:1" { return true }
        if cleaned.hasPrefix("fe80:") || cleaned.hasPrefix("fc") || cleaned.hasPrefix("fd") { return true }
        if cleaned.hasPrefix("::ffff:") {
            let v4 = String(cleaned.dropFirst(7))
            return isBlockedIPv4(v4)
        }
        return false
    }

    private func validatePublicURL(_ rawUrl: String) throws -> URL {
        let trimmed = rawUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host?.lowercased(),
              !host.isEmpty else {
            throw NSError(domain: "LocalMedia", code: 400, userInfo: [NSLocalizedDescriptionKey: "Only valid http:// and https:// URLs are allowed."])
        }

        if host == "localhost" || host.hasSuffix(".localhost") || host.hasSuffix(".local") || host.hasSuffix(".internal") {
            throw NSError(domain: "LocalMedia", code: 403, userInfo: [NSLocalizedDescriptionKey: "Access to local or internal hosts is blocked."])
        }

        if isBlockedIPv4(host) || isBlockedIPv6(host) {
            throw NSError(domain: "LocalMedia", code: 403, userInfo: [NSLocalizedDescriptionKey: "Access to private or loopback IP addresses is blocked."])
        }

        var hints = addrinfo(
            ai_flags: AI_DEFAULT,
            ai_family: AF_UNSPEC,
            ai_socktype: SOCK_STREAM,
            ai_protocol: 0,
            ai_addrlen: 0,
            ai_canonname: nil,
            ai_addr: nil,
            ai_next: nil
        )
        var res: UnsafeMutablePointer<addrinfo>?
        if getaddrinfo(host, nil, &hints, &res) == 0, let first = res {
            defer { freeaddrinfo(res) }
            var ptr: UnsafeMutablePointer<addrinfo>? = first
            while let current = ptr {
                if let sockaddrPtr = current.pointee.ai_addr {
                    var hostname = [CChar](repeating: 0, count: Int(NI_MAXHOST))
                    let status = getnameinfo(
                        sockaddrPtr,
                        current.pointee.ai_addrlen,
                        &hostname,
                        socklen_t(hostname.count),
                        nil,
                        0,
                        NI_NUMERICHOST
                    )
                    if status == 0 {
                        let resolvedIp = String(cString: hostname)
                        if isBlockedIPv4(resolvedIp) || isBlockedIPv6(resolvedIp) {
                            throw NSError(domain: "LocalMedia", code: 403, userInfo: [NSLocalizedDescriptionKey: "Resolved host targets a private network address."])
                        }
                    }
                }
                ptr = current.pointee.ai_next
            }
        }

        return url
    }

    private func detectProvider(for url: URL) -> String {
        let host = (url.host ?? "").lowercased()
        if host.contains("youtube.com") || host.contains("youtu.be") { return "youtube" }
        if host.contains("tiktok.com") { return "tiktok" }
        if host.contains("instagram.com") { return "instagram" }
        if host.contains("facebook.com") || host.contains("fb.watch") { return "facebook" }
        if host.contains("vimeo.com") { return "vimeo" }
        if host.contains("soundcloud.com") { return "soundcloud" }
        return "direct"
    }

    private func isYtdlpPlatform(_ provider: String) -> Bool {
        return ["youtube", "tiktok", "instagram", "facebook", "vimeo", "soundcloud"].contains(provider)
    }

    // MARK: - Time & HTML Extraction Helpers

    private func parseTimestampSeconds(_ raw: String?) -> Double? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else {
            return nil
        }
        let parts = raw.split(separator: ":").compactMap { Double($0) }
        if parts.count == 2 {
            return parts[0] * 60.0 + parts[1]
        }
        if parts.count == 3 {
            return parts[0] * 3600.0 + parts[1] * 60.0 + parts[2]
        }
        return Double(raw)
    }

    private func extractFirstMatch(pattern: String, in text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive, .dotMatchesLineSeparators]) else {
            return nil
        }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        guard let match = regex.firstMatch(in: text, options: [], range: range),
              match.numberOfRanges > 1,
              let groupRange = Range(match.range(at: 1), in: text) else {
            return nil
        }
        return String(text[groupRange]).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func looksLikeDirectMediaContentType(_ contentType: String, url: URL) -> Bool {
        let lower = contentType.lowercased()
        if lower.hasPrefix("video/") || lower.hasPrefix("audio/") { return true }
        let ext = url.pathExtension.lowercased()
        return ["mp4", "m4v", "mov", "webm", "mp3", "m4a", "wav", "flac", "opus", "ogg", "aac"].contains(ext)
    }

    // MARK: - Analyze URL

    @objc func analyzeUrl(_ call: CAPPluginCall) {
        guard let rawUrl = call.getString("url"), !rawUrl.isEmpty else {
            call.reject("Missing URL parameter.")
            return
        }

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let url = try self.validatePublicURL(rawUrl)
                let provider = self.detectProvider(for: url)
                if self.isYtdlpPlatform(provider) {
                    call.reject("iOS Standalone Mode supports direct media links and HTML5 audio/video pages. Switch to Remote Server Mode in Settings to analyze and download from \(provider.capitalized).")
                    return
                }

                var headReq = URLRequest(url: url)
                headReq.httpMethod = "HEAD"
                headReq.timeoutInterval = 15

                let sem = DispatchSemaphore(value: 0)
                var headResp: HTTPURLResponse?
                var headErr: Error?
                self.downloadSession.dataTask(with: headReq) { _, resp, err in
                    headResp = resp as? HTTPURLResponse
                    headErr = err
                    sem.signal()
                }.resume()
                sem.wait()

                var resolvedUrl = headResp?.url ?? url
                var contentType = (headResp?.value(forHTTPHeaderField: "Content-Type") ?? "").lowercased()
                var contentLength = headResp?.expectedContentLength ?? -1

                var title = resolvedUrl.deletingPathExtension().lastPathComponent
                if title.isEmpty || title == "/" {
                    title = resolvedUrl.host ?? "Direct Media"
                }
                var thumbnailUrl: String? = nil

                if headErr != nil || (!self.looksLikeDirectMediaContentType(contentType, url: resolvedUrl) && contentType.contains("html")) || contentType.isEmpty {
                    var getReq = URLRequest(url: url)
                    getReq.httpMethod = "GET"
                    getReq.setValue("bytes=0-131071", forHTTPHeaderField: "Range")
                    getReq.timeoutInterval = 15

                    let getSem = DispatchSemaphore(value: 0)
                    var bodyData: Data?
                    var getResp: HTTPURLResponse?
                    self.downloadSession.dataTask(with: getReq) { data, resp, _ in
                        bodyData = data
                        getResp = resp as? HTTPURLResponse
                        getSem.signal()
                    }.resume()
                    getSem.wait()

                    if let finalUrl = getResp?.url {
                        _ = try self.validatePublicURL(finalUrl.absoluteString)
                        resolvedUrl = finalUrl
                    }
                    if let respCt = getResp?.value(forHTTPHeaderField: "Content-Type") {
                        contentType = respCt.lowercased()
                    }
                    if contentLength <= 0, let cl = getResp?.expectedContentLength, cl > 0 {
                        contentLength = cl
                    }

                    if !self.looksLikeDirectMediaContentType(contentType, url: resolvedUrl),
                       let data = bodyData,
                       let html = String(data: data, encoding: .utf8) ?? String(data: data, encoding: .ascii) {
                        if let ogTitle = self.extractFirstMatch(pattern: #"<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']"#, in: html) ??
                            self.extractFirstMatch(pattern: #"<title[^>]*>([^<]+)</title>"#, in: html) {
                            title = ogTitle
                        }
                        if let ogImage = self.extractFirstMatch(pattern: #"<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']"#, in: html) {
                            thumbnailUrl = URL(string: ogImage, relativeTo: resolvedUrl)?.absoluteString
                        }

                        let candidateMedia =
                            self.extractFirstMatch(pattern: #"<meta[^>]+property=["']og:video(?::secure_url)?["'][^>]+content=["']([^"']+)["']"#, in: html) ??
                            self.extractFirstMatch(pattern: #"<meta[^>]+property=["']og:audio["'][^>]+content=["']([^"']+)["']"#, in: html) ??
                            self.extractFirstMatch(pattern: #"<(?:video|audio)[^>]+src=["']([^"']+)["']"#, in: html) ??
                            self.extractFirstMatch(pattern: #"<source[^>]+src=["']([^"']+)["']"#, in: html)

                        if let found = candidateMedia, let mediaUrl = URL(string: found, relativeTo: resolvedUrl) {
                            _ = try self.validatePublicURL(mediaUrl.absoluteString)
                            resolvedUrl = mediaUrl
                            contentType = self.mimeTypeForExtension(mediaUrl.pathExtension)
                        } else {
                            call.reject("No direct video/audio streams found on this webpage in iOS Standalone Mode. Switch to Remote Server Mode in Settings for yt-dlp sites.")
                            return
                        }
                    }
                }

                let ext = resolvedUrl.pathExtension.isEmpty ? (contentType.hasPrefix("audio/") ? "m4a" : "mp4") : resolvedUrl.pathExtension.lowercased()
                let isAudioOnly = contentType.hasPrefix("audio/") || ["mp3", "m4a", "wav", "flac", "opus", "ogg", "aac"].contains(ext)
                let sizeVal: Any = contentLength > 0 ? contentLength : NSNull()

                var formats: [[String: Any]] = []
                if !isAudioOnly {
                    formats.append([
                        "format_id": "direct-video",
                        "media_type": "video",
                        "container": ext == "webm" ? "mp4" : ext,
                        "resolution_label": "Source (\(ext.uppercased()))",
                        "width": NSNull(),
                        "height": NSNull(),
                        "fps": NSNull(),
                        "vcodec": "source",
                        "acodec": "aac",
                        "filesize_bytes": sizeVal,
                        "is_audio_only": false,
                        "is_video_only": false,
                    ])
                }
                formats.append([
                    "format_id": "ios-m4a",
                    "media_type": "audio",
                    "container": isAudioOnly ? ext : "m4a",
                    "resolution_label": isAudioOnly ? "Source Audio (\(ext.uppercased()))" : "M4A Audio (AAC Local Extract)",
                    "width": NSNull(),
                    "height": NSNull(),
                    "fps": NSNull(),
                    "vcodec": NSNull(),
                    "acodec": "aac",
                    "filesize_bytes": sizeVal,
                    "is_audio_only": true,
                    "is_video_only": false,
                ])

                var result: [String: Any] = [
                    "url": resolvedUrl.absoluteString,
                    "provider": "direct",
                    "capabilities": ["direct_media", "avfoundation_trim", "avfoundation_m4a"],
                    "is_playlist": false,
                    "title": title,
                    "duration_seconds": NSNull(),
                    "author": resolvedUrl.host ?? "Direct HTTP",
                    "source_is_lossy": true,
                    "formats": formats,
                    "available_subtitles": [],
                    "playlist_items": [],
                    "compliance_notice": "iOS Standalone Mode uses Apple URLSession and AVFoundation for authorized direct media URLs, local trimming, and M4A extraction."
                ]
                if let thumb = thumbnailUrl {
                    result["thumbnail_url"] = thumb
                }
                call.resolve(result)
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    // MARK: - Download / Pause / Cancel

    @objc func startDownload(_ call: CAPPluginCall) {
        guard let jobUuid = call.getString("job_uuid"),
              let rawUrl = call.getString("url"),
              let mediaType = call.getString("media_type"),
              let targetFormat = call.getString("target_format") else {
            call.reject("Missing required download parameters.")
            return
        }

        let title = call.getString("title") ?? "media"
        let trimStart = call.getString("trim_start")
        let trimEnd = call.getString("trim_end")
        let provider = call.getString("provider") ?? ""

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let url = try self.validatePublicURL(rawUrl)
                let detected = provider.isEmpty ? self.detectProvider(for: url) : provider
                if self.isYtdlpPlatform(detected) {
                    call.reject("iOS Standalone Mode only downloads authorized direct HTTP/HTTPS media streams. Switch to Remote Server Mode in Settings for \(detected.capitalized).")
                    return
                }

                let now = Date()
                let ctx = DownloadJobContext(
                    jobUuid: jobUuid,
                    mediaType: mediaType,
                    targetFormat: targetFormat.lowercased(),
                    title: title,
                    trimStart: trimStart,
                    trimEnd: trimEnd,
                    startedAt: now,
                    lastEmitAt: now,
                    lastBytes: 0
                )

                self.stateLock.lock()
                self.cancelledJobs.remove(jobUuid)
                self.pausedJobs.remove(jobUuid)
                let savedResumeData = self.resumeDataMap.removeValue(forKey: jobUuid)
                let task: URLSessionDownloadTask
                if let resumeData = savedResumeData {
                    task = self.downloadSession.downloadTask(withResumeData: resumeData)
                } else {
                    task = self.downloadSession.downloadTask(with: url)
                }
                self.activeTasks[jobUuid] = task
                self.taskMetaMap[task.taskIdentifier] = ctx
                self.stateLock.unlock()

                self.emitProgress(
                    jobUuid: jobUuid,
                    status: "downloading",
                    progress: 0,
                    downloadedBytes: 0,
                    totalBytes: nil,
                    speedBps: 0,
                    etaSeconds: nil,
                    stageMessage: "Starting iOS URLSession download..."
                )

                task.resume()
                call.resolve([
                    "job_uuid": jobUuid,
                    "status": "downloading"
                ])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func pauseDownload(_ call: CAPPluginCall) {
        guard let jobUuid = call.getString("job_uuid") else {
            call.reject("Missing job_uuid.")
            return
        }

        stateLock.lock()
        let task = activeTasks[jobUuid]
        if task != nil {
            pausedJobs.insert(jobUuid)
        }
        stateLock.unlock()

        if let task = task {
            task.cancel { [weak self] resumeData in
                guard let self = self else { return }
                if let data = resumeData {
                    self.stateLock.lock()
                    self.resumeDataMap[jobUuid] = data
                    self.stateLock.unlock()
                }
                self.emitProgress(
                    jobUuid: jobUuid,
                    status: "paused",
                    progress: 0,
                    downloadedBytes: 0,
                    totalBytes: nil,
                    speedBps: 0,
                    etaSeconds: nil,
                    stageMessage: "Download paused"
                )
            }
        }
        call.resolve()
    }

    @objc func cancelDownload(_ call: CAPPluginCall) {
        guard let jobUuid = call.getString("job_uuid") else {
            call.reject("Missing job_uuid.")
            return
        }

        stateLock.lock()
        cancelledJobs.insert(jobUuid)
        pausedJobs.remove(jobUuid)
        resumeDataMap.removeValue(forKey: jobUuid)
        let task = activeTasks.removeValue(forKey: jobUuid)
        if let t = task {
            taskMetaMap.removeValue(forKey: t.taskIdentifier)
        }
        stateLock.unlock()

        task?.cancel()
        emitProgress(
            jobUuid: jobUuid,
            status: "cancelled",
            progress: 0,
            downloadedBytes: 0,
            totalBytes: nil,
            speedBps: 0,
            etaSeconds: nil,
            stageMessage: "Download cancelled"
        )
        call.resolve()
    }

    // MARK: - URLSessionDownloadDelegate

    public func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didWriteData bytesWritten: Int64,
        totalBytesWritten: Int64,
        totalBytesExpectedToWrite: Int64
    ) {
        stateLock.lock()
        guard var ctx = taskMetaMap[downloadTask.taskIdentifier] else {
            stateLock.unlock()
            return
        }
        let now = Date()
        let elapsedSinceLast = now.timeIntervalSince(ctx.lastEmitAt)
        if elapsedSinceLast < 0.35 && totalBytesWritten != totalBytesExpectedToWrite {
            stateLock.unlock()
            return
        }
        let totalElapsed = max(0.1, now.timeIntervalSince(ctx.startedAt))
        let speed = Double(totalBytesWritten) / totalElapsed
        ctx.lastEmitAt = now
        ctx.lastBytes = totalBytesWritten
        taskMetaMap[downloadTask.taskIdentifier] = ctx
        stateLock.unlock()

        let pct: Double = totalBytesExpectedToWrite > 0
            ? min(92.0, (Double(totalBytesWritten) / Double(totalBytesExpectedToWrite)) * 90.0)
            : 25.0
        let eta: Int? = (totalBytesExpectedToWrite > 0 && speed > 0)
            ? Int(Double(totalBytesExpectedToWrite - totalBytesWritten) / speed)
            : nil

        emitProgress(
            jobUuid: ctx.jobUuid,
            status: "downloading",
            progress: pct,
            downloadedBytes: totalBytesWritten,
            totalBytes: totalBytesExpectedToWrite > 0 ? totalBytesExpectedToWrite : nil,
            speedBps: speed,
            etaSeconds: eta,
            stageMessage: "Downloading on iOS..."
        )
    }

    public func urlSession(
        _ session: URLSession,
        downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        stateLock.lock()
        let ctx = taskMetaMap.removeValue(forKey: downloadTask.taskIdentifier)
        if let ctx = ctx {
            activeTasks.removeValue(forKey: ctx.jobUuid)
        }
        stateLock.unlock()

        guard let ctx = ctx else { return }

        do {
            let root = try mediaRootDirectory()
            let responseExt = (downloadTask.response?.url?.pathExtension ?? "").lowercased()
            let suggestedExt = ((downloadTask.response?.suggestedFilename as NSString?)?.pathExtension ?? "").lowercased()
            let sourceExt = !responseExt.isEmpty ? responseExt : (!suggestedExt.isEmpty ? suggestedExt : "mp4")

            let tempSourceUrl = root.appendingPathComponent("\(ctx.jobUuid)_raw.\(sourceExt)")
            if FileManager.default.fileExists(atPath: tempSourceUrl.path) {
                try FileManager.default.removeItem(at: tempSourceUrl)
            }
            try FileManager.default.moveItem(at: location, to: tempSourceUrl)

            processDownloadedFile(sourceUrl: tempSourceUrl, ctx: ctx)
        } catch {
            emitProgress(
                jobUuid: ctx.jobUuid,
                status: "failed",
                progress: 0,
                downloadedBytes: 0,
                totalBytes: nil,
                speedBps: 0,
                etaSeconds: nil,
                stageMessage: nil,
                errorMessage: error.localizedDescription
            )
        }
    }

    public func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let error = error else { return }
        stateLock.lock()
        let ctx = taskMetaMap.removeValue(forKey: task.taskIdentifier)
        if let ctx = ctx {
            activeTasks.removeValue(forKey: ctx.jobUuid)
        }
        let isPaused = ctx.map { pausedJobs.contains($0.jobUuid) } ?? false
        let isCancelled = ctx.map { cancelledJobs.contains($0.jobUuid) } ?? false
        stateLock.unlock()

        guard let ctx = ctx, !isPaused, !isCancelled else { return }
        let nsErr = error as NSError
        if nsErr.code == NSURLErrorCancelled { return }

        emitProgress(
            jobUuid: ctx.jobUuid,
            status: "failed",
            progress: 0,
            downloadedBytes: 0,
            totalBytes: nil,
            speedBps: 0,
            etaSeconds: nil,
            stageMessage: nil,
            errorMessage: error.localizedDescription
        )
    }

    // MARK: - AVFoundation Processing (Convert / Trim / Extract M4A)

    @objc func convertLocalFile(_ call: CAPPluginCall) {
        guard let jobUuid = call.getString("job_uuid"),
              let sourceFilename = call.getString("source_filename"),
              let mediaType = call.getString("media_type"),
              let targetFormat = call.getString("target_format") else {
            call.reject("Missing conversion parameters.")
            return
        }

        let title = call.getString("title") ?? "converted"
        let trimStart = call.getString("trim_start")
        let trimEnd = call.getString("trim_end")

        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let cleanName = try self.safeFilename(sourceFilename)
                let root = try self.mediaRootDirectory()
                let sourceUrl = root.appendingPathComponent(cleanName)
                guard FileManager.default.fileExists(atPath: sourceUrl.path) else {
                    call.reject("Source file not found in local library.")
                    return
                }

                let ctx = DownloadJobContext(
                    jobUuid: jobUuid,
                    mediaType: mediaType,
                    targetFormat: targetFormat.lowercased(),
                    title: title,
                    trimStart: trimStart,
                    trimEnd: trimEnd,
                    startedAt: Date(),
                    lastEmitAt: Date(),
                    lastBytes: 0
                )

                call.resolve([
                    "job_uuid": jobUuid,
                    "status": "processing"
                ])

                self.processDownloadedFile(sourceUrl: sourceUrl, ctx: ctx, deleteSourceOnSuccess: false)
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    private func processDownloadedFile(sourceUrl: URL, ctx: DownloadJobContext, deleteSourceOnSuccess: Bool = true) {
        do {
            let root = try mediaRootDirectory()
            let trimStartSec = parseTimestampSeconds(ctx.trimStart)
            let trimEndSec = parseTimestampSeconds(ctx.trimEnd)
            let needsTrim = (trimStartSec != nil || trimEndSec != nil)

            let srcExt = sourceUrl.pathExtension.lowercased()
            let wantsAudio = ctx.mediaType == "audio" || ["m4a", "mp3", "wav", "flac", "opus"].contains(ctx.targetFormat)
            let outExt: String
            if wantsAudio {
                outExt = (srcExt == ctx.targetFormat && !needsTrim) ? srcExt : "m4a"
            } else {
                outExt = (srcExt == ctx.targetFormat && !needsTrim) ? srcExt : "mp4"
            }

            let safeStem = sanitizeStem(ctx.title)
            let storedFilename = "\(safeStem)_\(String(ctx.jobUuid.prefix(8))).\(outExt)"
            let destUrl = root.appendingPathComponent(storedFilename)
            if FileManager.default.fileExists(atPath: destUrl.path) {
                try FileManager.default.removeItem(at: destUrl)
            }

            let asset = AVURLAsset(url: sourceUrl)
            let durationSec = max(0, CMTimeGetSeconds(asset.duration))
            let needsExport = needsTrim || (wantsAudio && srcExt != outExt) || (!wantsAudio && srcExt == "mov" && outExt == "mp4")

            if needsExport {
                emitProgress(
                    jobUuid: ctx.jobUuid,
                    status: "processing",
                    progress: 93,
                    downloadedBytes: 0,
                    totalBytes: nil,
                    speedBps: 0,
                    etaSeconds: 2,
                    stageMessage: wantsAudio ? "Extracting M4A audio via AVFoundation..." : "Trimming/remuxing MP4 via AVFoundation..."
                )

                let preset = wantsAudio ? AVAssetExportPresetAppleM4A : AVAssetExportPresetHighestQuality
                guard let exporter = AVAssetExportSession(asset: asset, presetName: preset) else {
                    throw NSError(domain: "LocalMedia", code: 500, userInfo: [NSLocalizedDescriptionKey: "AVAssetExportSession unavailable for this media format on iOS."])
                }

                exporter.outputURL = destUrl
                exporter.outputFileType = wantsAudio ? .m4a : .mp4
                exporter.shouldOptimizeForNetworkUse = true

                if needsTrim, durationSec.isFinite, durationSec > 0 {
                    let startVal = max(0, trimStartSec ?? 0)
                    let endVal = min(durationSec, trimEndSec ?? durationSec)
                    if endVal > startVal {
                        let startTime = CMTime(seconds: startVal, preferredTimescale: 600)
                        let endTime = CMTime(seconds: endVal, preferredTimescale: 600)
                        exporter.timeRange = CMTimeRange(start: startTime, end: endTime)
                    }
                }

                let exportSem = DispatchSemaphore(value: 0)
                exporter.exportAsynchronously {
                    exportSem.signal()
                }
                exportSem.wait()

                if exporter.status != .completed {
                    throw exporter.error ?? NSError(domain: "LocalMedia", code: 500, userInfo: [NSLocalizedDescriptionKey: "AVFoundation export failed."])
                }

                if deleteSourceOnSuccess {
                    try? FileManager.default.removeItem(at: sourceUrl)
                }
            } else {
                if deleteSourceOnSuccess {
                    try FileManager.default.moveItem(at: sourceUrl, to: destUrl)
                } else {
                    try FileManager.default.copyItem(at: sourceUrl, to: destUrl)
                }
            }

            let attrs = try FileManager.default.attributesOfItem(atPath: destUrl.path)
            let fileSize = (attrs[.size] as? NSNumber)?.int64Value ?? 0
            let finalAsset = AVURLAsset(url: destUrl)
            let finalDuration = CMTimeGetSeconds(finalAsset.duration)
            let durationInt: Any = (finalDuration.isFinite && finalDuration > 0) ? Int(round(finalDuration)) : NSNull()
            let displayName = "\(ctx.title).\(outExt)"

            var resultObj: [String: Any] = [
                "stored_filename": storedFilename,
                "display_filename": displayName,
                "mime_type": mimeTypeForExtension(outExt),
                "file_size_bytes": fileSize,
                "scan_status": "clean",
                "title": ctx.title
            ]
            resultObj["duration_seconds"] = durationInt

            emitProgress(
                jobUuid: ctx.jobUuid,
                status: "completed",
                progress: 100,
                downloadedBytes: fileSize,
                totalBytes: fileSize,
                speedBps: 0,
                etaSeconds: 0,
                stageMessage: "Saved to iOS Media Library",
                result: resultObj
            )
        } catch {
            emitProgress(
                jobUuid: ctx.jobUuid,
                status: "failed",
                progress: 0,
                downloadedBytes: 0,
                totalBytes: nil,
                speedBps: 0,
                etaSeconds: nil,
                stageMessage: nil,
                errorMessage: error.localizedDescription
            )
        }
    }

    private func emitProgress(
        jobUuid: String,
        status: String,
        progress: Double,
        downloadedBytes: Int64,
        totalBytes: Int64?,
        speedBps: Double,
        etaSeconds: Int?,
        stageMessage: String?,
        errorMessage: String? = nil,
        result: [String: Any]? = nil
    ) {
        var payload: [String: Any] = [
            "job_uuid": jobUuid,
            "status": status,
            "progress": progress,
            "downloaded_bytes": downloadedBytes,
            "speed_bps": speedBps
        ]
        if let totalBytes = totalBytes { payload["total_bytes"] = totalBytes }
        if let etaSeconds = etaSeconds { payload["eta_seconds"] = etaSeconds }
        if let stageMessage = stageMessage { payload["stage_message"] = stageMessage }
        if let errorMessage = errorMessage { payload["error_message"] = errorMessage }
        if let result = result { payload["result"] = result }

        notifyListeners("downloadProgress", data: payload)
    }

    // MARK: - File Management, Probe, Share

    @objc func getFileUri(_ call: CAPPluginCall) {
        guard let storedFilename = call.getString("stored_filename") else {
            call.reject("Missing stored_filename.")
            return
        }
        do {
            let clean = try safeFilename(storedFilename)
            let url = try mediaRootDirectory().appendingPathComponent(clean)
            call.resolve([
                "path": url.path,
                "uri": url.absoluteString
            ])
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func probeLocalFile(_ call: CAPPluginCall) {
        guard let storedFilename = call.getString("stored_filename") else {
            call.reject("Missing stored_filename.")
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let clean = try self.safeFilename(storedFilename)
                let url = try self.mediaRootDirectory().appendingPathComponent(clean)
                guard FileManager.default.fileExists(atPath: url.path) else {
                    call.reject("File not found.")
                    return
                }
                let asset = AVURLAsset(url: url)
                let durationSec = CMTimeGetSeconds(asset.duration)
                let attrs = try FileManager.default.attributesOfItem(atPath: url.path)
                let fileSize = (attrs[.size] as? NSNumber)?.doubleValue ?? 0
                let bitrate = (durationSec.isFinite && durationSec > 0) ? Int((fileSize * 8.0) / durationSec) : 0

                var streams: [[String: Any]] = []
                for track in asset.tracks {
                    var streamDict: [String: Any] = [
                        "codec_type": track.mediaType == .video ? "video" : (track.mediaType == .audio ? "audio" : "other"),
                        "codec_name": track.mediaType == .video ? "h264/hevc" : "aac"
                    ]
                    if track.mediaType == .video {
                        let size = track.naturalSize.applying(track.preferredTransform)
                        streamDict["width"] = Int(abs(size.width))
                        streamDict["height"] = Int(abs(size.height))
                    }
                    streams.append(streamDict)
                }

                call.resolve([
                    "format": [
                        "format_long_name": self.formatLabel(url.pathExtension),
                        "duration": durationSec.isFinite ? String(format: "%.2f", durationSec) : "0",
                        "bit_rate": String(bitrate)
                    ],
                    "streams": streams
                ])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func shareLocalFile(_ call: CAPPluginCall) {
        guard let storedFilename = call.getString("stored_filename") else {
            call.reject("Missing stored_filename.")
            return
        }
        do {
            let clean = try safeFilename(storedFilename)
            let url = try mediaRootDirectory().appendingPathComponent(clean)
            guard FileManager.default.fileExists(atPath: url.path) else {
                call.reject("File not found.")
                return
            }
            DispatchQueue.main.async {
                let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                if let pop = vc.popoverPresentationController, let rootView = self.bridge?.viewController?.view {
                    pop.sourceView = rootView
                    pop.sourceRect = CGRect(x: rootView.bounds.midX, y: rootView.bounds.midY, width: 1, height: 1)
                }
                self.bridge?.viewController?.present(vc, animated: true) {
                    call.resolve()
                }
            }
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func deleteLocalFile(_ call: CAPPluginCall) {
        do {
            let root = try mediaRootDirectory()
            if let stored = call.getString("stored_filename"), !stored.isEmpty {
                let clean = try safeFilename(stored)
                let fileUrl = root.appendingPathComponent(clean)
                if FileManager.default.fileExists(atPath: fileUrl.path) {
                    try FileManager.default.removeItem(at: fileUrl)
                }
            }
            if let thumb = call.getString("thumbnail_filename"), !thumb.isEmpty {
                let cleanThumb = try safeFilename(thumb)
                let thumbUrl = root.appendingPathComponent(cleanThumb)
                if FileManager.default.fileExists(atPath: thumbUrl.path) {
                    try FileManager.default.removeItem(at: thumbUrl)
                }
            }
            call.resolve()
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func updateEngine(_ call: CAPPluginCall) {
        call.resolve([
            "status": "ready",
            "version": "iOS AVFoundation + URLSession 1.0"
        ])
    }

    // MARK: - Device Media Scanner (Local Documents + Apple Music Library)

    @objc func hasPhoneMediaPermission(_ call: CAPPluginCall) {
        let status = MPMediaLibrary.authorizationStatus()
        call.resolve(["granted": status == .authorized])
    }

    @objc func scanPhoneMedia(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .userInitiated).async {
            var items: [[String: Any]] = []

            if let root = try? self.mediaRootDirectory(),
               let urls = try? FileManager.default.contentsOfDirectory(at: root, includingPropertiesForKeys: [.fileSizeKey], options: [.skipsHiddenFiles]) {
                for url in urls {
                    let ext = url.pathExtension.lowercased()
                    guard ["mp4", "m4v", "mov", "webm", "mp3", "m4a", "wav", "flac", "opus", "ogg"].contains(ext) else { continue }
                    let isAudio = ["mp3", "m4a", "wav", "flac", "opus", "ogg"].contains(ext)
                    let attrs = try? FileManager.default.attributesOfItem(atPath: url.path)
                    let size = (attrs?[.size] as? NSNumber)?.int64Value ?? 0
                    let asset = AVURLAsset(url: url)
                    let dur = CMTimeGetSeconds(asset.duration)
                    let durInt = (dur.isFinite && dur > 0) ? Int(round(dur)) : 0
                    items.append([
                        "id": "ios_doc_\(url.lastPathComponent)",
                        "title": url.deletingPathExtension().lastPathComponent,
                        "display_filename": url.lastPathComponent,
                        "author": "Files App",
                        "mime_type": self.mimeTypeForExtension(ext),
                        "container": ext,
                        "media_type": isAudio ? "audio" : "video",
                        "file_size_bytes": size,
                        "duration_seconds": durInt,
                        "content_uri": url.absoluteString,
                        "file_path": url.path
                    ])
                }
            }

            let authSem = DispatchSemaphore(value: 0)
            var authorized = MPMediaLibrary.authorizationStatus() == .authorized
            if MPMediaLibrary.authorizationStatus() == .notDetermined {
                MPMediaLibrary.requestAuthorization { status in
                    authorized = (status == .authorized)
                    authSem.signal()
                }
                authSem.wait()
            }

            if authorized {
                let query = MPMediaQuery.songs()
                if let collections = query.items {
                    for song in collections.prefix(250) {
                        guard let assetUrl = song.assetURL else { continue }
                        let title = song.title ?? "Untitled Audio"
                        let artist = song.artist ?? "iPhone Music Library"
                        items.append([
                            "id": "ios_ipod_\(song.persistentID)",
                            "title": title,
                            "display_filename": "\(title).m4a",
                            "author": artist,
                            "mime_type": "audio/mp4",
                            "container": "m4a",
                            "media_type": "audio",
                            "file_size_bytes": Int64(song.playbackDuration * 16000),
                            "duration_seconds": Int(round(song.playbackDuration)),
                            "content_uri": assetUrl.absoluteString,
                            "file_path": assetUrl.path
                        ])
                    }
                }
            }

            call.resolve(["items": items])
        }
    }

    // MARK: - Background Playback (AVAudioSession + AVPlayer + Lock Screen Controls)

    private func configureAudioSessionIfNeeded() {
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback, mode: .default, options: [])
            try session.setActive(true)
        } catch {
            CAPLog.print("LocalMediaPlugin AVAudioSession error: \(error.localizedDescription)")
        }

        if !remoteCommandsConfigured {
            remoteCommandsConfigured = true
            let center = MPRemoteCommandCenter.shared()
            center.playCommand.isEnabled = true
            center.pauseCommand.isEnabled = true
            center.nextTrackCommand.isEnabled = true
            center.previousTrackCommand.isEnabled = true

            center.playCommand.addTarget { [weak self] _ in
                self?.avPlayer?.playImmediately(atRate: self?.playbackRate ?? 1.0)
                self?.emitPlaybackState()
                return .success
            }
            center.pauseCommand.addTarget { [weak self] _ in
                self?.avPlayer?.pause()
                self?.emitPlaybackState()
                return .success
            }
            center.nextTrackCommand.addTarget { [weak self] _ in
                self?.emitPlaybackState(action: "next")
                return .success
            }
            center.previousTrackCommand.addTarget { [weak self] _ in
                self?.emitPlaybackState(action: "prev")
                return .success
            }
        }
    }

    private func updateNowPlayingInfo() {
        guard let player = avPlayer else { return }
        let current = CMTimeGetSeconds(player.currentTime())
        let duration = player.currentItem.map { CMTimeGetSeconds($0.duration) } ?? 0
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: currentTrackTitle,
            MPMediaItemPropertyArtist: currentTrackArtist,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: current.isFinite ? current : 0,
            MPNowPlayingInfoPropertyPlaybackRate: player.rate
        ]
        if duration.isFinite && duration > 0 {
            info[MPMediaItemPropertyPlaybackDuration] = duration
        }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func emitPlaybackState(ended: Bool = false, action: String? = nil) {
        guard let player = avPlayer else { return }
        let current = CMTimeGetSeconds(player.currentTime())
        let duration = player.currentItem.map { CMTimeGetSeconds($0.duration) } ?? 0
        var data: [String: Any] = [
            "isPlaying": player.rate > 0,
            "currentTime": current.isFinite ? max(0, current) : 0,
            "duration": (duration.isFinite && duration > 0) ? duration : 0,
            "ended": ended
        ]
        if let action = action {
            data["action"] = action
        }
        updateNowPlayingInfo()
        notifyListeners("bgPlayback", data: data)
    }

    @objc func bgPlay(_ call: CAPPluginCall) {
        guard let uri = call.getString("uri"), !uri.isEmpty else {
            call.reject("Missing uri for playback.")
            return
        }
        let title = call.getString("title") ?? "Media Downloader Pro"
        let artist = call.getString("artist") ?? "Local Library"
        let startMs = call.getDouble("start_ms") ?? 0
        let speed = Float(call.getDouble("speed") ?? 1.0)

        DispatchQueue.main.async {
            self.configureAudioSessionIfNeeded()
            self.cleanupPlayerObservers()

            let url: URL
            if uri.hasPrefix("http://") || uri.hasPrefix("https://") || uri.hasPrefix("file://") || uri.hasPrefix("ipod-library://") {
                guard let parsed = URL(string: uri) else {
                    call.reject("Invalid media URI.")
                    return
                }
                url = parsed
            } else {
                url = URL(fileURLWithPath: uri)
            }

            self.currentTrackTitle = title
            self.currentTrackArtist = artist
            self.playbackRate = speed > 0 ? speed : 1.0

            let item = AVPlayerItem(url: url)
            if self.avPlayer == nil {
                self.avPlayer = AVPlayer(playerItem: item)
            } else {
                self.avPlayer?.replaceCurrentItem(with: item)
            }

            if startMs > 0 {
                let targetTime = CMTime(seconds: startMs / 1000.0, preferredTimescale: 600)
                self.avPlayer?.seek(to: targetTime)
            }

            self.avPlayer?.playImmediately(atRate: self.playbackRate)

            self.playerTimeObserver = self.avPlayer?.addPeriodicTimeObserver(
                forInterval: CMTime(seconds: 0.5, preferredTimescale: 600),
                queue: .main
            ) { [weak self] _ in
                self?.emitPlaybackState()
            }

            self.playerEndObserver = NotificationCenter.default.addObserver(
                forName: .AVPlayerItemDidPlayToEndTime,
                object: item,
                queue: .main
            ) { [weak self] _ in
                self?.emitPlaybackState(ended: true)
            }

            self.emitPlaybackState()
            call.resolve()
        }
    }

    @objc func bgPause(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.avPlayer?.pause()
            self.emitPlaybackState()
            call.resolve()
        }
    }

    @objc func bgResume(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.configureAudioSessionIfNeeded()
            self.avPlayer?.playImmediately(atRate: self.playbackRate)
            self.emitPlaybackState()
            call.resolve()
        }
    }

    @objc func bgSeek(_ call: CAPPluginCall) {
        let posMs = call.getDouble("position_ms") ?? 0
        DispatchQueue.main.async {
            let target = CMTime(seconds: max(0, posMs / 1000.0), preferredTimescale: 600)
            self.avPlayer?.seek(to: target) { [weak self] _ in
                self?.emitPlaybackState()
                call.resolve()
            }
        }
    }

    @objc func bgSetSpeed(_ call: CAPPluginCall) {
        let speed = Float(call.getDouble("speed") ?? 1.0)
        DispatchQueue.main.async {
            self.playbackRate = speed > 0 ? speed : 1.0
            if let player = self.avPlayer, player.rate > 0 {
                player.rate = self.playbackRate
            }
            self.emitPlaybackState()
            call.resolve()
        }
    }

    @objc func bgStop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.cleanupPlayerObservers()
            self.avPlayer?.pause()
            self.avPlayer?.replaceCurrentItem(with: nil)
            MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
            try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            self.notifyListeners("bgPlayback", data: [
                "isPlaying": false,
                "currentTime": 0,
                "duration": 0,
                "action": "stop"
            ])
            call.resolve()
        }
    }

    private func cleanupPlayerObservers() {
        if let obs = playerTimeObserver {
            avPlayer?.removeTimeObserver(obs)
            playerTimeObserver = nil
        }
        if let endObs = playerEndObserver {
            NotificationCenter.default.removeObserver(endObs)
            playerEndObserver = nil
        }
    }

    // MARK: - Additional Native Helpers

    @objc func consumeSharedUrl(_ call: CAPPluginCall) {
        call.resolve(["url": NSNull()])
    }

    @objc func isWifiConnected(_ call: CAPPluginCall) {
        let monitor = NWPathMonitor()
        let sem = DispatchSemaphore(value: 0)
        var wifi = false
        var connected = false
        var netType = "none"
        monitor.pathUpdateHandler = { path in
            connected = (path.status == .satisfied)
            if path.usesInterfaceType(.wifi) || path.usesInterfaceType(.wiredEthernet) {
                wifi = true
                netType = "wifi"
            } else if path.usesInterfaceType(.cellular) {
                netType = "cellular"
            } else if connected {
                netType = "other"
            }
            monitor.cancel()
            sem.signal()
        }
        let q = DispatchQueue(label: "mdp.nw.check")
        monitor.start(queue: q)
        _ = sem.wait(timeout: .now() + 1.5)
        call.resolve([
            "wifi": wifi,
            "connected": connected,
            "network_type": netType
        ])
    }

    @objc func updateLocalTags(_ call: CAPPluginCall) {
        guard let storedFilename = call.getString("stored_filename") else {
            call.reject("Missing stored_filename.")
            return
        }
        do {
            let clean = try safeFilename(storedFilename)
            let url = try mediaRootDirectory().appendingPathComponent(clean)
            let attrs = try FileManager.default.attributesOfItem(atPath: url.path)
            let size = (attrs[.size] as? NSNumber)?.int64Value ?? 0
            call.resolve(["file_size_bytes": size])
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func saveToPhoneGallery(_ call: CAPPluginCall) {
        shareLocalFile(call)
    }

    @objc func startQrShareServer(_ call: CAPPluginCall) {
        call.reject("Local Wi-Fi QR share socket is currently available on Android and Remote Server URL mode.")
    }

    @objc func stopQrShareServer(_ call: CAPPluginCall) {
        call.resolve()
    }

    @objc func setSystemBarsTheme(_ call: CAPPluginCall) {
        call.resolve()
    }
}
